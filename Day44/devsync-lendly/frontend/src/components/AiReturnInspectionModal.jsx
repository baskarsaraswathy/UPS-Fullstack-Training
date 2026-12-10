import React, { useEffect, useState } from "react";
import {
  getReturnByBooking,
  getUserById,
  runAiDamageInspection,
  completeReturn,
  createDamageReport,
  getApiErrorMessage,
} from "../services/api";
import { IconCheck, IconX, IconAlertTriangle, IconPackage } from "./Icons";
import TrustScoreBadge from "./TrustScoreBadge";
import { supabase } from "../lib/supabase";
import {
  DEFAULT_PRODUCT_IMAGE,
  getSafeImageSrc,
  handleProductImageError,
  isUsableImageUrl,
} from "../utils/productImage";

function extractRawPhotoUrl(entry) {
  if (typeof entry === "string") return entry.trim();
  if (entry && typeof entry === "object") {
    const candidate = entry.imageUrl || entry.url || entry.publicUrl || entry.path || "";
    return typeof candidate === "string" ? candidate.trim() : "";
  }
  return "";
}

function resolveInspectionPhotoSrc(entry) {
  const trimmed = extractRawPhotoUrl(entry);
  if (!trimmed) return DEFAULT_PRODUCT_IMAGE;

  if (
    !trimmed.startsWith("http://") &&
    !trimmed.startsWith("https://") &&
    !trimmed.startsWith("data:image/") &&
    !trimmed.startsWith("blob:") &&
    !trimmed.startsWith("/")
  ) {
    const storagePath = trimmed.replace(/^item-images\//, "");
    const { data } = supabase.storage
      .from("item-images")
      .getPublicUrl(storagePath);
    return getSafeImageSrc(data?.publicUrl || "");
  }

  return getSafeImageSrc(trimmed);
}

function InspectionPhotoThumbnail({ entry, label }) {
  const raw = extractRawPhotoUrl(entry);
  const resolved = resolveInspectionPhotoSrc(entry);
  const [failed, setFailed] = useState(() => !isUsableImageUrl(resolved) || resolved === DEFAULT_PRODUCT_IMAGE);

  useEffect(() => {
    setFailed(!isUsableImageUrl(resolved) || resolved === DEFAULT_PRODUCT_IMAGE);
  }, [resolved]);

  if (failed) {
    return (
      <div
        title={raw.startsWith("blob:") ? `${label}: expired browser preview URL` : `${label}: image unavailable`}
        style={{
          width: "100%",
          height: "76px",
          borderRadius: "6px",
          background: "linear-gradient(135deg, #e3f1ff, #cfe6ff)",
          border: "1px dashed #93c5fd",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: "3px",
          color: "#1e40af",
          fontSize: "10.5px",
          fontWeight: 600,
          textAlign: "center",
          padding: "4px",
          boxSizing: "border-box",
        }}
      >
        <IconPackage size={16} />
        <span>{label}</span>
        <span style={{ fontSize: "9.5px", color: "#475569", fontWeight: 500 }}>
          Unavailable
        </span>
      </div>
    );
  }

  return (
    <img
      src={resolved}
      alt={label}
      onError={(e) => {
        handleProductImageError(e);
        setFailed(true);
      }}
      style={{
        width: "100%",
        height: "76px",
        objectFit: "cover",
        objectPosition: "center",
        borderRadius: "6px",
        display: "block",
        background: "#e3f1ff",
      }}
    />
  );
}

function InspectionPhotoGrid({ photos, labelPrefix, emptyText }) {
  if (!photos || photos.length === 0) {
    return <p style={{ fontSize: "12px", color: "#64748b", margin: 0 }}>{emptyText}</p>;
  }

  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px" }}>
      {photos.map((entry, i) => (
        <InspectionPhotoThumbnail
          key={i}
          entry={entry}
          label={`${labelPrefix} ${i + 1}`}
        />
      ))}
    </div>
  );
}

/**
 * Lender verification panel for RETURNED bookings:
 * - Compares pickup baseline photos vs. return photos
 * - Triggers AI Visual Damage Inspection (POST /api/returns/{id}/ai-inspect)
 * - Auto-clears deposit & completes return if clean, or pre-fills a damage claim if damaged.
 */
function AiReturnInspectionModal({ booking, onClose, onCompleted, onDamageReported }) {
  const [returnRecord, setReturnRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [inspecting, setInspecting] = useState(false);
  const [aiResult, setAiResult] = useState(null);
  const [relist, setRelist] = useState(true);
  const [damageDesc, setDamageDesc] = useState("");
  const [damageCost, setDamageCost] = useState("");
  const [borrowerTrustScore, setBorrowerTrustScore] = useState(
    () => booking?.borrower?.trustScore ?? 85
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setBorrowerTrustScore(booking?.borrower?.trustScore ?? 85);
    if (!booking?.renterId || booking?.borrower?.trustScore != null) return;
    let active = true;
    getUserById(booking.renterId)
      .then((u) => {
        if (active && u?.trustScore != null) {
          setBorrowerTrustScore(u.trustScore);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [booking?.renterId, booking?.borrower?.trustScore]);

  useEffect(() => {
    if (!booking?.bookingId) return;
    let active = true;
    setLoading(true);
    getReturnByBooking(booking.bookingId)
      .then((rec) => {
        if (!active) return;
        setReturnRecord(rec);
        if (rec?.aiInspection) {
          setAiResult(rec.aiInspection);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [booking?.bookingId]);

  if (!booking) return null;

  const pickupPhotos = booking.pickupPhotos || [];
  const returnPhotos = returnRecord?.returnPhotos || booking.returnPhotos || [];
  const returnId = returnRecord?.returnId || booking.returnId || booking.bookingId;

  const handleRunAiInspection = async () => {
    try {
      setInspecting(true);
      setError("");
      const result = await runAiDamageInspection(returnId, {
        bookingId: booking.bookingId,
        pickupPhotos,
        returnPhotos,
      });
      setAiResult(result);
      if (result?.renterTrustScore != null) {
        setBorrowerTrustScore(result.renterTrustScore);
      } else if (booking?.renterId) {
        getUserById(booking.renterId)
          .then((u) => {
            if (u?.trustScore != null) setBorrowerTrustScore(u.trustScore);
          })
          .catch(() => {});
      }
      if (result?.isDamaged ?? result?.aiDetected) {
        setDamageDesc(result.damageDescription || result.summary || result.aiAnalysisSummary || "");
        setDamageCost(result.damageCost != null ? String(result.damageCost) : "");
      } else {
        setDamageDesc("");
        setDamageCost("");
      }
    } catch (err) {
      setError(getApiErrorMessage(err, "AI damage inspection failed."));
    } finally {
      setInspecting(false);
    }
  };

  const handleCompleteCleanReturn = async () => {
    try {
      setSubmitting(true);
      setError("");
      await completeReturn(booking.bookingId, relist);
      onCompleted(booking.bookingId, relist);
    } catch (err) {
      setError(getApiErrorMessage(err, "Failed to complete return."));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitDamageClaim = async (e) => {
    e.preventDefault();
    if (!damageDesc.trim()) return;
    try {
      setSubmitting(true);
      setError("");
      await createDamageReport({
        bookingId: booking.bookingId,
        damageDescription: damageDesc.trim(),
        damageCost: Number(damageCost || 0),
        aiDetected: Boolean(aiResult?.aiDetected),
        aiConfidence: aiResult?.aiConfidence,
        aiAnalysisSummary: aiResult?.aiAnalysisSummary,
      });
      onDamageReported(booking.bookingId);
    } catch (err) {
      setError(err.response?.data?.message || "Failed to submit damage claim.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="modal-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting && !inspecting) onClose();
      }}
    >
      <div className="modal-card innovative" style={{ maxWidth: "640px" }}>
        <button
          type="button"
          className="modal-close-btn"
          onClick={onClose}
          disabled={submitting || inspecting}
        >
          <IconX size={16} />
        </button>

        <div className="modal-header-with-badge">
          <div className="modal-icon-badge primary">
            <IconPackage size={22} />
          </div>
          <div className="modal-header-text">
            <h2>Return & AI Damage Inspection</h2>
            <p style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              <span>Booking #{booking.bookingId} • {booking.item?.itemName || `Item #${booking.itemId}`}</span>
              <TrustScoreBadge score={borrowerTrustScore} compact />
            </p>
          </div>
        </div>

        {loading ? (
          <p className="workflow-message">Loading return details...</p>
        ) : (
          <div style={{ display: "grid", gap: "14px", marginTop: "14px" }}>
            {returnRecord?.remarks && (
              <div className="modal-summary-box">
                <div className="modal-summary-row">
                  <span className="modal-summary-label">Borrower Remarks</span>
                  <span className="modal-summary-value">{returnRecord.remarks}</span>
                </div>
              </div>
            )}

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
              <div style={{ padding: "10px", borderRadius: "10px", background: "var(--bg-surface-subtle)", border: "1px solid var(--border)" }}>
                <strong style={{ fontSize: "12.5px", display: "block", marginBottom: "8px", color: "var(--text)" }}>
                  Pre-Rental Baseline ({pickupPhotos.length})
                </strong>
                <InspectionPhotoGrid
                  photos={pickupPhotos}
                  labelPrefix="Pickup"
                  emptyText="No baseline photos recorded."
                />
              </div>

              <div style={{ padding: "10px", borderRadius: "10px", background: "var(--bg-surface-subtle)", border: "1px solid var(--border)" }}>
                <strong style={{ fontSize: "12.5px", display: "block", marginBottom: "8px", color: "var(--text)" }}>
                  Return Photos ({returnPhotos.length})
                </strong>
                <InspectionPhotoGrid
                  photos={returnPhotos}
                  labelPrefix="Return"
                  emptyText="No return photos uploaded."
                />
              </div>
            </div>

            {!aiResult && (
              <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
                <button
                  type="button"
                  className="workflow-button"
                  onClick={handleRunAiInspection}
                  disabled={inspecting}
                >
                  {inspecting ? "Analyzing Photos with Gemini Vision..." : "Run AI Damage Inspection"}
                </button>
              </div>
            )}

            {error && <p className="workflow-message" style={{ color: "var(--error-text)", background: "var(--error-bg)", borderColor: "var(--error-border)" }}>{error}</p>}

            {aiResult && (() => {
              const isDamaged = Boolean(aiResult.isDamaged ?? aiResult.aiDetected);
              const rawConf = aiResult.confidence ?? aiResult.aiConfidence;
              const confidencePct = rawConf != null
                ? (Number(rawConf) <= 1 ? Math.round(Number(rawConf) * 100) : Math.round(Number(rawConf)))
                : null;
              const issues = Array.isArray(aiResult.detectedIssues) ? aiResult.detectedIssues : [];
              const depositAction = aiResult.recommendedDepositAction || (isDamaged ? "HOLD_FOR_REVIEW" : "RELEASE_FULL");

              return (
                <div
                  style={{
                    padding: "14px",
                    borderRadius: "10px",
                    border: isDamaged ? "1px solid var(--error-border)" : "1px solid var(--success-border)",
                    background: isDamaged ? "var(--error-bg)" : "var(--success-bg)",
                    display: "grid",
                    gap: "10px",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                    <strong style={{ color: isDamaged ? "var(--error-text)" : "var(--success-text)", fontSize: "14px" }}>
                      {isDamaged ? "AI Detected Potential Damage" : "AI Verification Clean — Deposit Cleared"}
                    </strong>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                      {confidencePct != null && (
                        <span
                          style={{
                            fontSize: "12px",
                            fontWeight: 700,
                            color: "var(--text)",
                            background: "var(--card)",
                            padding: "2px 8px",
                            borderRadius: "999px",
                            border: "1px solid var(--border)",
                          }}
                        >
                          Confidence: {confidencePct}%
                        </span>
                      )}
                      <span
                        style={{
                          fontSize: "11px",
                          fontWeight: 700,
                          padding: "2px 8px",
                          borderRadius: "999px",
                          border: isDamaged ? "1px solid var(--error-border)" : "1px solid var(--success-border)",
                          background: "var(--card)",
                          color: isDamaged ? "var(--error-text)" : "var(--success-text)",
                        }}
                      >
                        {depositAction}
                      </span>
                    </div>
                  </div>

                  <p style={{ margin: 0, fontSize: "13px", color: "var(--text)", lineHeight: 1.5 }}>
                    {aiResult.summary || aiResult.aiAnalysisSummary}
                  </p>

                  {issues.length > 0 && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                      {issues.map((issue, idx) => (
                        <span
                          key={idx}
                          style={{
                            fontSize: "11.5px",
                            fontWeight: 600,
                            padding: "3px 9px",
                            borderRadius: "999px",
                            background: "var(--card)",
                            color: "var(--error-text)",
                            border: "1px solid var(--error-border)",
                          }}
                        >
                          {issue}
                        </span>
                      ))}
                    </div>
                  )}

                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", paddingTop: "4px" }}>
                    {aiResult.aiProvider && (
                      <span style={{ fontSize: "11px", color: "var(--muted)", fontWeight: 600 }}>
                        Analyzed via {aiResult.aiProvider}
                      </span>
                    )}
                    <button
                      type="button"
                      className="workflow-button secondary"
                      onClick={handleRunAiInspection}
                      disabled={inspecting || submitting}
                      style={{ padding: "6px 12px", fontSize: "12px" }}
                    >
                      {inspecting ? "Re-running Gemini Vision..." : "Re-run AI Vision Analysis"}
                    </button>
                  </div>
                </div>
              );
            })()}

            {(aiResult?.isDamaged ?? aiResult?.aiDetected) ? (
              <form onSubmit={handleSubmitDamageClaim} style={{ display: "grid", gap: "10px" }}>
                <label>
                  Itemized Damage Claim Description
                  <textarea
                    rows="2"
                    value={damageDesc}
                    onChange={(e) => setDamageDesc(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Estimated Repair / Claim Cost (₹)
                  <input
                    type="number"
                    min="0"
                    value={damageCost}
                    onChange={(e) => setDamageCost(e.target.value)}
                    required
                  />
                </label>
                <div className="modal-actions">
                  <button
                    type="button"
                    className="workflow-button secondary"
                    onClick={handleCompleteCleanReturn}
                    disabled={submitting}
                  >
                    Waive & Complete Return
                  </button>
                  <button
                    type="submit"
                    className="workflow-button danger"
                    disabled={submitting || !damageDesc.trim()}
                  >
                    <IconAlertTriangle size={14} />
                    {submitting ? "Submitting Claim..." : "Submit Damage Claim"}
                  </button>
                </div>
              </form>
            ) : (
              <>
                <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13.5px" }}>
                  <input
                    type="checkbox"
                    checked={relist}
                    onChange={(e) => setRelist(e.target.checked)}
                    style={{ width: "auto" }}
                  />
                  Automatically relist item as available after completing return
                </label>

                <div className="modal-actions">
                  <button
                    type="button"
                    className="workflow-button secondary"
                    onClick={onClose}
                    disabled={submitting}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="workflow-button success"
                    onClick={handleCompleteCleanReturn}
                    disabled={submitting}
                  >
                    <IconCheck size={14} />
                    {submitting ? "Completing..." : "Release Deposit & Complete Return"}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default AiReturnInspectionModal;
