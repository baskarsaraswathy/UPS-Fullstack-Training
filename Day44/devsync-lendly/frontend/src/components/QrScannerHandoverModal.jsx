import React, { useCallback, useEffect, useRef, useState } from "react";
import { Html5Qrcode } from "html5-qrcode";
import ImageCaptureUploader from "./ImageCaptureUploader";
import {
  verifyPickupHandover,
  uploadImageToStorage,
  getApiErrorMessage,
} from "../services/api";
import { IconCheck, IconX, IconPackage, IconAlertTriangle } from "./Icons";

/**
 * Lender modal for scanning the borrower's pickup QR code (live getUserMedia stream
 * with BarcodeDetector + html5-qrcode frame decoding fallback) and capturing 2 baseline
 * condition photos via live webcam or file picker before transitioning to IN_USE.
 */
function QrScannerHandoverModal({ booking, onClose, onVerified }) {
  const [qrToken, setQrToken] = useState("");
  const [scannerActive, setScannerActive] = useState(false);
  const [scannerReady, setScannerReady] = useState(false);
  const [scannerStatus, setScannerStatus] = useState("");
  const [scannerError, setScannerError] = useState("");
  const [baselinePhotos, setBaselinePhotos] = useState([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");

  const qrVideoRef = useRef(null);
  const qrCanvasRef = useRef(null);
  const qrStreamRef = useRef(null);
  const scanTimerRef = useRef(null);
  const html5DecoderRef = useRef(null);
  const scanningFrameRef = useRef(false);

  const decoderElementId = `qr-offscreen-decoder-${booking?.bookingId || "modal"}`;

  const stopScanner = useCallback(() => {
    if (scanTimerRef.current) {
      clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (qrStreamRef.current) {
      qrStreamRef.current.getTracks().forEach((track) => track.stop());
      qrStreamRef.current = null;
    }
    if (qrVideoRef.current) {
      qrVideoRef.current.srcObject = null;
    }
    if (html5DecoderRef.current) {
      try {
        html5DecoderRef.current.clear();
      } catch {
        // Ignore cleanup errors
      }
      html5DecoderRef.current = null;
    }
    scanningFrameRef.current = false;
    setScannerReady(false);
    setScannerActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopScanner();
    };
  }, [stopScanner]);

  if (!booking) return null;

  const decodeFrame = async () => {
    if (scanningFrameRef.current) return;
    const video = qrVideoRef.current;
    if (!video || video.readyState < 2 || !video.videoWidth) return;

    scanningFrameRef.current = true;
    try {
      // 1. Prefer native BarcodeDetector when supported (Chrome/Edge)
      if (typeof window !== "undefined" && "BarcodeDetector" in window) {
        try {
          const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
          const barcodes = await detector.detect(video);
          const hit = barcodes.find((b) => b?.rawValue?.trim());
          if (hit) {
            const token = hit.rawValue.trim();
            setQrToken(token);
            setScannerStatus("QR code detected and token populated.");
            stopScanner();
            return;
          }
        } catch {
          // Fall back to html5-qrcode frame decoding below
        }
      }

      // 2. Fallback: capture frame onto hidden canvas & scan via Html5Qrcode.scanFile
      const canvas = qrCanvasRef.current;
      if (canvas) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

        const blob = await new Promise((resolve) =>
          canvas.toBlob(resolve, "image/png")
        );
        if (blob) {
          if (!html5DecoderRef.current) {
            html5DecoderRef.current = new Html5Qrcode(decoderElementId);
          }
          const frameFile = new File([blob], "qr-frame.png", { type: "image/png" });
          try {
            const decoded = await html5DecoderRef.current.scanFile(frameFile, false);
            if (decoded && decoded.trim()) {
              setQrToken(decoded.trim());
              setScannerStatus("QR code detected and token populated.");
              stopScanner();
            }
          } catch {
            // No QR code found in this frame yet
          }
        }
      }
    } finally {
      scanningFrameRef.current = false;
    }
  };

  const startScanner = async () => {
    stopScanner();
    setScannerError("");
    setScannerStatus("");
    setError("");

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error("Live camera scanning is unsupported in this browser.");
      }

      setScannerActive(true);
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
      } catch {
        // Fallback for desktop webcams that reject facingMode constraints
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        });
      }

      qrStreamRef.current = stream;
      if (qrVideoRef.current) {
        qrVideoRef.current.srcObject = stream;
        await qrVideoRef.current.play().catch(() => {});
      }
      setScannerReady(true);

      scanTimerRef.current = setInterval(decodeFrame, 280);
    } catch (err) {
      stopScanner();
      if (err?.name === "NotAllowedError" || err?.name === "PermissionDeniedError") {
        setScannerError(
          "Camera permission denied. Allow camera access in your browser address bar or enter the QR token manually below."
        );
      } else if (err?.name === "NotFoundError" || err?.name === "DevicesNotFoundError") {
        setScannerError(
          "No camera found on this device. Please paste or type the borrower's LENDLY-QR token manually below."
        );
      } else {
        setScannerError(
          err?.message || "Camera unavailable. Enter the borrower's QR token manually below."
        );
      }
    }
  };

  const uploadPickupPhotos = async () => {
    const urls = [];
    for (const item of baselinePhotos) {
      const fileObj = item instanceof File ? item : item.file;
      const publicUrl = await uploadImageToStorage(`handover/${booking.bookingId}`, fileObj);
      urls.push(publicUrl);
    }
    return urls;
  };

  const handleVerifySubmit = async (e) => {
    e.preventDefault();
    setError("");

    if (!qrToken.trim()) {
      setError("Please scan or enter the borrower's pickup QR token.");
      return;
    }
    if (baselinePhotos.length < 2) {
      setError("Please capture or upload 2 baseline condition photos before handover.");
      return;
    }

    try {
      setIsSubmitting(true);
      stopScanner();
      const photoUrls = await uploadPickupPhotos();
      const result = await verifyPickupHandover(booking.bookingId, {
        qrToken: qrToken.trim(),
        pickupPhotos: photoUrls,
      });
      onVerified(result, photoUrls);
    } catch (err) {
      setError(
        getApiErrorMessage(err, "Pickup verification failed. Please check the QR token and photo upload.")
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <div
        className="modal-overlay"
        onClick={(e) => {
          if (e.target === e.currentTarget && !isSubmitting) {
            stopScanner();
            onClose();
          }
        }}
      >
        <div className="modal-card innovative" style={{ maxWidth: "560px" }}>
          <button
            type="button"
            className="modal-close-btn"
            onClick={() => {
              stopScanner();
              onClose();
            }}
            disabled={isSubmitting}
          >
            <IconX size={16} />
          </button>

          <div className="modal-header-with-badge">
            <div className="modal-icon-badge primary">
              <IconPackage size={22} />
            </div>
            <div className="modal-header-text">
              <h2>Verify Pickup Handover</h2>
              <p>
                Booking #{booking.bookingId} • {booking.item?.itemName || `Item #${booking.itemId}`}
              </p>
            </div>
          </div>

          <form onSubmit={handleVerifySubmit} style={{ display: "grid", gap: "14px", marginTop: "14px" }}>
            <div style={{ padding: "12px", borderRadius: "10px", background: "var(--bg-surface-subtle)", border: "1px solid var(--border)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px", gap: "8px" }}>
                <strong style={{ fontSize: "13.5px" }}>1. Scan Borrower QR Code</strong>
                {!scannerActive ? (
                  <button
                    type="button"
                    className="workflow-button secondary"
                    onClick={startScanner}
                    disabled={isSubmitting}
                  >
                    📷 Open Camera Scanner
                  </button>
                ) : (
                  <button
                    type="button"
                    className="workflow-button danger"
                    onClick={stopScanner}
                  >
                    Stop Scanner
                  </button>
                )}
              </div>

              {scannerActive && (
                <div className="camera-preview-frame" style={{ marginBottom: "10px", marginTop: "4px" }}>
                  <video
                    ref={qrVideoRef}
                    autoPlay
                    playsInline
                    muted
                    className="camera-video-element"
                  />
                  {!scannerReady && (
                    <div className="camera-status-overlay">Starting QR camera scanner...</div>
                  )}
                  {scannerReady && (
                    <div
                      style={{
                        position: "absolute",
                        inset: "18% 24%",
                        border: "2.5px dashed rgba(56, 189, 248, 0.95)",
                        borderRadius: "12px",
                        pointerEvents: "none",
                        boxShadow: "0 0 0 9999px rgba(15, 23, 42, 0.28)",
                      }}
                    />
                  )}
                </div>
              )}

              <canvas ref={qrCanvasRef} style={{ display: "none" }} />
              <div id={decoderElementId} style={{ display: "none" }} />

              {scannerStatus && (
                <p style={{ fontSize: "12.5px", color: "var(--success-text)", fontWeight: 600, margin: "4px 0 8px" }}>
                  {scannerStatus}
                </p>
              )}

              {scannerError && (
                <p style={{ fontSize: "12.5px", color: "var(--warning-text)", margin: "4px 0 8px" }}>
                  {scannerError}
                </p>
              )}

              <label style={{ display: "block", fontSize: "12.5px", color: "var(--muted)" }}>
                QR Handover Token
                <input
                  type="text"
                  value={qrToken}
                  onChange={(e) => setQrToken(e.target.value)}
                  placeholder="Scanned token or paste LENDLY-QR-..."
                  style={{ marginTop: "4px" }}
                />
              </label>
            </div>

            <div style={{ padding: "12px", borderRadius: "10px", background: "var(--bg-surface-subtle)", border: "1px solid var(--border)" }}>
              <ImageCaptureUploader
                maxFiles={2}
                files={baselinePhotos}
                onChange={(nextFiles) => {
                  setError("");
                  setBaselinePhotos(nextFiles);
                }}
                label="2. Capture Baseline Condition Photos"
                hint="Required for Gemini AI return comparison"
                onBeforeOpenCamera={stopScanner}
                disabled={isSubmitting}
              />
            </div>

            {error && (
              <div style={{ display: "flex", alignItems: "center", gap: "8px", color: "var(--error-text)", fontSize: "13px", background: "var(--error-bg)", border: "1px solid var(--error-border)", padding: "8px 12px", borderRadius: "8px" }}>
                <IconAlertTriangle size={16} />
                <span>{error}</span>
              </div>
            )}

            <div className="modal-actions">
              <button
                type="button"
                className="workflow-button secondary"
                onClick={() => {
                  stopScanner();
                  onClose();
                }}
                disabled={isSubmitting}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="workflow-button success"
                disabled={isSubmitting || baselinePhotos.length < 2 || !qrToken.trim()}
              >
                <IconCheck size={14} />
                {isSubmitting ? "Verifying Handover..." : "Confirm Pickup & Start Rental"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}

export default QrScannerHandoverModal;
