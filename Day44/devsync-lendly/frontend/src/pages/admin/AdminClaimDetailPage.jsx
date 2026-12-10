import React, { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  getAdminClaimDetail,
  markAdminClaimUnderReview,
  resolveAdminClaim,
  getApiErrorMessage,
} from "../../services/api";
import InnovativeToast from "../../components/InnovativeNotification";
import {
  AdminTableSkeleton,
  ConfirmDialog,
  ErrorState,
  PageHeader,
  StatusBadge,
  formatINR,
} from "../../components/admin/AdminUI";

function parsePhotoList(raw, fallbackUrl = null) {
  const list = [];
  if (Array.isArray(raw)) {
    list.push(...raw);
  } else if (typeof raw === "string" && raw.trim()) {
    const trimmed = raw.trim();
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) list.push(...parsed);
      } catch {
        list.push(...trimmed.split(",").map((s) => s.trim()));
      }
    } else {
      list.push(...trimmed.split(",").map((s) => s.trim()));
    }
  }
  if (fallbackUrl && !list.includes(fallbackUrl)) {
    list.unshift(fallbackUrl);
  }
  return list.filter(Boolean);
}

function PhotoStrip({ title, photos, emptyLabel = "No photos uploaded." }) {
  return (
    <div style={{ display: "grid", gap: "8px" }}>
      <strong style={{ fontSize: "12px", color: "var(--muted)" }}>{title}</strong>
      {photos && photos.length > 0 ? (
        <div className="claim-photo-strip">
          {photos.map((src, idx) => (
            <a key={`${title}-${idx}`} href={src} target="_blank" rel="noreferrer">
              <img src={src} alt={`${title} ${idx + 1}`} className="claim-photo-thumb" />
            </a>
          ))}
        </div>
      ) : (
        <span style={{ fontSize: "12px", color: "var(--muted)" }}>{emptyLabel}</span>
      )}
    </div>
  );
}

function AdminClaimDetailPage() {
  const { claimId } = useParams();
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState(null);

  const [approvedAmount, setApprovedAmount] = useState("");
  const [amountError, setAmountError] = useState("");
  const [resolutionNote, setResolutionNote] = useState("");
  const [relistItem, setRelistItem] = useState(true);
  const [pendingDecision, setPendingDecision] = useState(null);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await getAdminClaimDetail(claimId);
      setDetail(data);
      const claimed = Number(data?.claim?.claimedAmount ?? data?.claim?.damageCost ?? 0);
      const deposit = Number(data?.heldDepositAmount ?? data?.depositAmount ?? 0);
      const cap = deposit > 0 ? Math.min(claimed, deposit) : claimed;
      setApprovedAmount(String(cap));
      setAmountError("");
    } catch (err) {
      setError(getApiErrorMessage(err, "Unable to load claim detail."));
    } finally {
      setLoading(false);
    }
  }, [claimId]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const handleMarkUnderReview = async () => {
    try {
      setSubmitting(true);
      await markAdminClaimUnderReview(claimId);
      setToast({
        type: "info",
        title: "Moved to Under Review",
        message: `Claim #${claimId} is now under active review.`,
      });
      await loadDetail();
    } catch (err) {
      setToast({
        type: "error",
        title: "Action Failed",
        message: getApiErrorMessage(err, "Failed to update claim status."),
      });
    } finally {
      setSubmitting(false);
    }
  };

  const openConfirmDecision = (resolution) => {
    const deposit = Number(detail?.heldDepositAmount ?? detail?.depositAmount ?? 0);
    const claimed = Number(detail?.claim?.claimedAmount ?? detail?.claim?.damageCost ?? 0);
    const fullAmount = deposit > 0 ? Math.min(claimed, deposit) : claimed;

    let payOwner = 0;
    if (resolution === "APPROVED") {
      payOwner = fullAmount;
    } else if (resolution === "PARTIALLY_APPROVED") {
      const parsed = Number(approvedAmount);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        setAmountError("Enter a positive settlement amount.");
        return;
      }
      if (deposit > 0 && parsed > deposit) {
        setAmountError(`Amount cannot exceed deposit held (${formatINR(deposit)}).`);
        return;
      }
      payOwner = parsed;
    }
    setAmountError("");
    const refundRenter = Math.max(0, deposit - payOwner);
    setPendingDecision({ resolution, payOwner, refundRenter });
  };

  const executeResolve = async () => {
    if (!pendingDecision) return;
    const { resolution, payOwner } = pendingDecision;
    try {
      setSubmitting(true);
      await resolveAdminClaim(claimId, {
        resolution,
        approvedAmount: resolution === "REJECTED" ? 0 : payOwner,
        resolutionNote: resolutionNote.trim() || undefined,
        relistItem,
      });
      setPendingDecision(null);
      setToast({
        type: "success",
        title: "Claim Resolved",
        message: `Claim #${claimId} marked ${resolution.replace(/_/g, " ")}.`,
      });
      await loadDetail();
    } catch (err) {
      setToast({
        type: "error",
        title: "Resolution Failed",
        message: getApiErrorMessage(err, "Failed to resolve claim."),
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <AdminTableSkeleton rows={5} />;
  if (error && !detail) return <ErrorState message={error} onRetry={loadDetail} />;
  if (!detail) return null;

  const claim = detail.claim || {};
  const booking = detail.booking || {};
  const item = detail.item || {};
  const returnRecord = detail.returnRecord || {};
  const claimStatus = String(claim.status || "PENDING").toUpperCase();
  const isOpen = ["PENDING", "UNDER_REVIEW"].includes(claimStatus);
  const depositHeld = Number(detail.heldDepositAmount ?? detail.depositAmount ?? 0);
  const claimedAmount = Number(claim.claimedAmount ?? claim.damageCost ?? 0);

  const pickupPhotos = parsePhotoList(booking.pickupPhotos);
  const returnPhotos = parsePhotoList(returnRecord.returnPhotos);
  const ownerEvidencePhotos = parsePhotoList(claim.evidencePhotos, claim.imageUrl);
  const borrowerPhotos = parsePhotoList(claim.borrowerPhotos);

  const parsedInput = Number(approvedAmount);
  const validInput =
    Number.isFinite(parsedInput) &&
    parsedInput > 0 &&
    (depositHeld <= 0 || parsedInput <= depositHeld);

  const previewOwner = validInput ? parsedInput : 0;
  const previewRenter = Math.max(0, depositHeld - previewOwner);

  return (
    <>
      <PageHeader
        title={`Claim #${claim.damageId} · ${item.itemName || `Booking #${booking.bookingId}`}`}
        description={`Booking #${booking.bookingId || claim.bookingId} · Owner: ${
          detail.owner?.name || "Owner"
        } · Borrower: ${detail.borrower?.name || "Borrower"}`}
        actions={
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <StatusBadge status={claimStatus} />
            <Link to="/admin/claims" className="workflow-button secondary sm">
              ← Back to Claims
            </Link>
          </div>
        }
      />

      <div className="adm-detail-grid">
        {/* Left Column: Evidence, AI Summary, Descriptions */}
        <div className="adm-detail-col">
          <section className="adm-card">
            <h2 style={{ margin: 0, fontSize: "16px" }}>Condition Comparison</h2>
            <div className="adm-photos-compare">
              <PhotoStrip
                title={`Pre-Rental Photos (${pickupPhotos.length})`}
                photos={pickupPhotos}
                emptyLabel="No baseline photos recorded."
              />
              <PhotoStrip
                title={`Return Photos (${returnPhotos.length})`}
                photos={returnPhotos}
                emptyLabel="No return photos recorded."
              />
            </div>
            <PhotoStrip
              title={`Owner Claim Evidence (${ownerEvidencePhotos.length})`}
              photos={ownerEvidencePhotos}
              emptyLabel="No additional owner evidence photos."
            />
          </section>

          {claim.aiAnalysisSummary && (
            <section className="adm-card">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                <h2 style={{ margin: 0, fontSize: "16px" }}>AI Condition Summary</h2>
                <span className="adm-status-badge tone-purple">
                  <span className="adm-status-dot" aria-hidden="true" />
                  Confidence: {Number(claim.aiConfidence ?? 0).toFixed(0)}%
                </span>
              </div>
              <p className="claim-status-desc">{claim.aiAnalysisSummary}</p>
            </section>
          )}

          <section className="adm-card">
            <h2 style={{ margin: 0, fontSize: "16px" }}>Owner Claim &amp; Borrower Response</h2>
            <div>
              <strong style={{ fontSize: "12px", color: "var(--muted)" }}>
                Owner Description
              </strong>
              <p className="claim-status-desc" style={{ marginTop: "4px" }}>
                {claim.damageDescription || "No description provided."}
              </p>
            </div>

            {claim.borrowerResponse ? (
              <div className="claim-borrower-reply">
                <strong>Borrower Response:</strong> {claim.borrowerResponse}
                <div style={{ marginTop: "8px" }}>
                  <PhotoStrip
                    title={`Borrower Photos (${borrowerPhotos.length})`}
                    photos={borrowerPhotos}
                    emptyLabel=""
                  />
                </div>
              </div>
            ) : (
              <p style={{ margin: 0, fontSize: "13px", color: "var(--muted)" }}>
                Borrower has not submitted a response yet.
              </p>
            )}
          </section>
        </div>

        {/* Right Column: Decision Panel + Activity Timeline */}
        <div className="adm-detail-col">
          <section className="adm-card">
            <h2 style={{ margin: 0, fontSize: "16px" }}>Settlement Decision</h2>
            <div className="claim-status-meta">
              <span>
                Claimed: <strong className="adm-num">{formatINR(claimedAmount)}</strong>
              </span>
              <span>
                Deposit held: <strong className="adm-num">{formatINR(depositHeld)}</strong>
              </span>
            </div>

            {claimStatus === "PENDING" && (
              <div>
                <button
                  type="button"
                  className="workflow-button secondary"
                  disabled={submitting}
                  onClick={handleMarkUnderReview}
                >
                  Move to Under Review
                </button>
              </div>
            )}

            {isOpen ? (
              <div style={{ display: "grid", gap: "16px" }}>
                <label className="adm-field">
                  Partial / Approved Amount (max {formatINR(depositHeld)})
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={depositHeld > 0 ? depositHeld : undefined}
                    value={approvedAmount}
                    onChange={(e) => {
                      const v = e.target.value;
                      setApprovedAmount(v);
                      const num = Number(v);
                      if (v && (!Number.isFinite(num) || num <= 0)) {
                        setAmountError("Enter a positive amount.");
                      } else if (depositHeld > 0 && num > depositHeld) {
                        setAmountError(`Cannot exceed deposit held (${formatINR(depositHeld)}).`);
                      } else {
                        setAmountError("");
                      }
                    }}
                    disabled={submitting}
                  />
                  {amountError && <span className="adm-field-error">{amountError}</span>}
                </label>

                <div className="adm-split-preview">
                  <span>
                    Pay to owner: <strong className="adm-num">{formatINR(previewOwner)}</strong>
                  </span>
                  <span>
                    Refund to borrower:{" "}
                    <strong className="adm-num">{formatINR(previewRenter)}</strong>
                  </span>
                </div>

                <label className="adm-field">
                  Resolution Notes
                  <textarea
                    rows={3}
                    placeholder="Explain the decision for owner and borrower..."
                    value={resolutionNote}
                    onChange={(e) => setResolutionNote(e.target.value)}
                    disabled={submitting}
                  />
                </label>

                <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13px" }}>
                  <input
                    type="checkbox"
                    checked={relistItem}
                    onChange={(e) => setRelistItem(e.target.checked)}
                    disabled={submitting}
                  />
                  Relist item as available after resolving claim
                </label>

                <div style={{ display: "grid", gap: "8px" }}>
                  <button
                    type="button"
                    className="workflow-button danger-solid"
                    disabled={submitting}
                    onClick={() => openConfirmDecision("APPROVED")}
                  >
                    Approve ({formatINR(depositHeld > 0 ? Math.min(claimedAmount, depositHeld) : claimedAmount)})
                  </button>
                  <button
                    type="button"
                    className="workflow-button secondary"
                    disabled={submitting || Boolean(amountError)}
                    onClick={() => openConfirmDecision("PARTIALLY_APPROVED")}
                  >
                    Partially approve
                  </button>
                  <button
                    type="button"
                    className="workflow-button success"
                    disabled={submitting}
                    onClick={() => openConfirmDecision("REJECTED")}
                  >
                    Reject
                  </button>
                </div>
              </div>
            ) : (
              <div className="adm-split-preview">
                <span>
                  Outcome: <strong>{claimStatus.replace(/_/g, " ")}</strong>
                </span>
                <span>
                  Approved payout:{" "}
                  <strong className="adm-num">{formatINR(claim.approvedAmount ?? 0)}</strong>
                </span>
                <span>
                  Deposit status: <strong>{booking.depositStatus || "—"}</strong>
                </span>
                {claim.resolutionNote && <span>Note: {claim.resolutionNote}</span>}
              </div>
            )}
          </section>

          <section className="adm-card">
            <h2 style={{ margin: 0, fontSize: "16px" }}>Activity Timeline</h2>
            {Array.isArray(detail.auditLogs) && detail.auditLogs.length > 0 ? (
              <div style={{ display: "grid", gap: "12px" }}>
                {detail.auditLogs.map((log) => (
                  <div
                    key={log.logId}
                    style={{
                      fontSize: "12px",
                      color: "var(--muted)",
                      borderLeft: "2px solid var(--border)",
                      paddingLeft: "12px",
                    }}
                  >
                    <strong style={{ color: "var(--text)" }}>{log.action}</strong>
                    <div>{log.newValues || log.oldValues || ""}</div>
                    <div>{log.createdAt ? new Date(log.createdAt).toLocaleString("en-IN") : ""}</div>
                  </div>
                ))}
              </div>
            ) : (
              <p style={{ margin: 0, fontSize: "13px", color: "var(--muted)" }}>
                {claim.reportedAt
                  ? `Claim filed on ${new Date(claim.reportedAt).toLocaleString("en-IN")}`
                  : "No admin activity recorded yet."}
              </p>
            )}
          </section>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(pendingDecision)}
        title="Confirm Claim Settlement"
        message={
          pendingDecision
            ? `Refund ${formatINR(pendingDecision.refundRenter)} to the renter, pay ${formatINR(
                pendingDecision.payOwner
              )} to the owner.`
            : ""
        }
        details={
          pendingDecision
            ? `Decision: ${pendingDecision.resolution.replace(/_/g, " ")} · Claim #${claim.damageId}`
            : null
        }
        confirmLabel="Confirm Settlement"
        confirmVariant={pendingDecision?.resolution === "REJECTED" ? "success" : "danger"}
        loading={submitting}
        onConfirm={executeResolve}
        onCancel={() => setPendingDecision(null)}
      />

      <InnovativeToast notification={toast} onClose={() => setToast(null)} />
    </>
  );
}

export default AdminClaimDetailPage;
