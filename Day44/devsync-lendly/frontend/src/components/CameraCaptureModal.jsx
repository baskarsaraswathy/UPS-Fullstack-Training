import React, { useCallback, useEffect, useRef, useState } from "react";
import { IconX } from "./Icons";

/**
 * Reusable live camera capture modal using navigator.mediaDevices.getUserMedia.
 * Draws the current <video> frame onto <canvas> and returns a real JPEG File object.
 */
function CameraCaptureModal({
  isOpen,
  title = "Take Live Photo",
  subtitle = "Frame the item clearly and click Capture Photo.",
  onCapture,
  onClose,
  onFallbackPicker,
}) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);

  const [facingMode, setFacingMode] = useState("environment");
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState("");

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
  }, []);

  const startStream = useCallback(
    async (requestedFacingMode) => {
      stopStream();
      setCameraError("");
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          throw new Error("Camera access is not supported by this browser.");
        }

        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: requestedFacingMode },
              width: { ideal: 1280 },
              height: { ideal: 960 },
            },
            audio: false,
          });
        } catch {
          // Desktop webcams often reject facingMode constraints; retry with generic video: true
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraReady(true);
      } catch (err) {
        if (err?.name === "NotAllowedError" || err?.name === "PermissionDeniedError") {
          setCameraError(
            "Camera permission denied. Allow camera access in your browser address bar or choose a file instead."
          );
        } else if (err?.name === "NotFoundError" || err?.name === "DevicesNotFoundError") {
          setCameraError(
            "No camera device found on this computer. Please choose an existing image file instead."
          );
        } else {
          setCameraError(
            err?.message || "Unable to open camera. You can still select an image from your device."
          );
        }
      }
    },
    [stopStream]
  );

  useEffect(() => {
    if (isOpen) {
      startStream(facingMode);
    } else {
      stopStream();
    }
    return () => {
      stopStream();
    };
  }, [isOpen, facingMode, startStream, stopStream]);

  if (!isOpen) return null;

  const handleCapture = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !cameraReady) return;

    const width = video.videoWidth || 1280;
    const height = video.videoHeight || 720;
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0, width, height);

    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setCameraError("Failed to capture photo frame. Please try again.");
          return;
        }
        const capturedFile = new File([blob], `camera-photo-${Date.now()}.jpg`, {
          type: "image/jpeg",
        });
        stopStream();
        onCapture?.(capturedFile);
      },
      "image/jpeg",
      0.9
    );
  };

  const handleClose = () => {
    stopStream();
    onClose?.();
  };

  return (
    <div
      className="modal-overlay"
      style={{ zIndex: 2200 }}
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="modal-card innovative" style={{ maxWidth: "560px" }}>
        <button
          type="button"
          className="modal-close-btn"
          onClick={handleClose}
          aria-label="Close camera"
        >
          <IconX size={16} />
        </button>

        <div className="modal-header-with-badge">
          <div className="modal-icon-badge primary">📷</div>
          <div className="modal-header-text">
            <h2>{title}</h2>
            <p>{subtitle}</p>
          </div>
        </div>

        <div className="camera-preview-frame">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="camera-video-element"
          />
          <canvas ref={canvasRef} style={{ display: "none" }} />
          {!cameraReady && !cameraError && (
            <div className="camera-status-overlay">Starting camera stream...</div>
          )}
        </div>

        {cameraError && (
          <div
            style={{
              marginTop: "10px",
              padding: "10px 12px",
              borderRadius: "8px",
              background: "#fef2f2",
              border: "1px solid #fecaca",
              color: "#b91c1c",
              fontSize: "13px",
            }}
          >
            <p style={{ margin: "0 0 8px" }}>{cameraError}</p>
            {onFallbackPicker && (
              <button
                type="button"
                className="workflow-button secondary"
                onClick={() => {
                  handleClose();
                  onFallbackPicker();
                }}
              >
                Use Device Camera / File Picker
              </button>
            )}
          </div>
        )}

        <div className="modal-actions" style={{ marginTop: "14px" }}>
          <button
            type="button"
            className="workflow-button secondary"
            onClick={() => setFacingMode((p) => (p === "environment" ? "user" : "environment"))}
          >
            Switch Camera
          </button>
          <button
            type="button"
            className="workflow-button secondary"
            onClick={handleClose}
          >
            Close
          </button>
          <button
            type="button"
            className="workflow-button"
            onClick={handleCapture}
            disabled={!cameraReady}
          >
            Capture Photo
          </button>
        </div>
      </div>
    </div>
  );
}

export default CameraCaptureModal;
