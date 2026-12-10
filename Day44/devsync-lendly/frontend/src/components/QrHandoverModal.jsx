import React, { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { getPickupQrToken } from "../services/api";
import { IconCheck, IconX, IconPackage } from "./Icons";

/**
 * Borrower modal that displays the cryptographic pickup QR code and token
 * for a CONFIRMED booking so the lender can scan it at physical handover.
 */
function QrHandoverModal({ booking, onClose }) {
  const [qrToken, setQrToken] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!booking?.bookingId) return;
    let active = true;
    setLoading(true);
    setError("");

    getPickupQrToken(booking.bookingId)
      .then((res) => {
        if (!active) return;
        const token = res?.pickupQrToken || res?.qrToken || res?.token || "";
        if (!token) {
          setError("Pickup QR token is not available yet.");
        } else {
          setQrToken(token);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err.response?.data?.message || "Unable to load pickup QR code.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [booking?.bookingId]);

  if (!booking) return null;

  const handleCopy = async () => {
    if (!qrToken) return;
    try {
      await navigator.clipboard.writeText(qrToken);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable
    }
  };

  return (
    <div
      className="modal-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card innovative" style={{ maxWidth: "460px" }}>
        <button
          type="button"
          className="modal-close-btn"
          onClick={onClose}
          title="Close"
        >
          <IconX size={16} />
        </button>

        <div className="modal-header-with-badge">
          <div className="modal-icon-badge primary">
            <IconPackage size={22} />
          </div>
          <div className="modal-header-text">
            <h2>Pickup Handover QR</h2>
            <p>
              Booking #{booking.bookingId} • {booking.item?.itemName || `Item #${booking.itemId}`}
            </p>
          </div>
        </div>

        <div style={{ textAlign: "center", padding: "18px 0" }}>
          {loading && <p className="workflow-message">Generating secure pickup QR...</p>}
          {!loading && error && <p className="workflow-message">{error}</p>}
          {!loading && !error && qrToken && (
            <>
              <div
                style={{
                  display: "inline-block",
                  padding: "16px",
                  background: "#ffffff",
                  borderRadius: "14px",
                  border: "1px solid #cbd5e1",
                  boxShadow: "0 4px 14px rgba(15, 23, 42, 0.08)",
                }}
              >
                <QRCodeSVG value={qrToken} size={196} level="M" />
              </div>

              <div
                style={{
                  marginTop: "14px",
                  padding: "10px 12px",
                  borderRadius: "8px",
                  background: "#f1f5f9",
                  fontFamily: "monospace",
                  fontSize: "12.5px",
                  wordBreak: "break-all",
                  color: "#0f172a",
                }}
              >
                {qrToken}
              </div>

              <button
                type="button"
                className="workflow-button secondary"
                style={{ marginTop: "10px" }}
                onClick={handleCopy}
              >
                <IconCheck size={14} />
                {copied ? "Token Copied!" : "Copy Handover Token"}
              </button>
            </>
          )}
        </div>

        <div className="modal-innovation-callout">
          <p className="callout-title" style={{ margin: "0 0 4px", fontWeight: 700, fontSize: "13px" }}>
            How Physical Handover Works
          </p>
          <p style={{ margin: 0, fontSize: "13px", color: "#475569" }}>
            Show this QR code to the lender at meetup. The lender will scan it and capture 2 baseline condition photos to activate your rental.
          </p>
        </div>

        <div className="modal-actions">
          <button type="button" className="workflow-button" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

export default QrHandoverModal;
