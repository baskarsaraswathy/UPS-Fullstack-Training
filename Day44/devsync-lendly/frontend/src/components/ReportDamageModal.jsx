import React, { useState } from "react";
import ImageCaptureUploader from "./ImageCaptureUploader";
import {
  createDamageReport,
  uploadImageToStorage,
  getApiErrorMessage,
} from "../services/api";
import { IconX, IconAlertTriangle } from "./Icons";
import {
  blockInvalidNumberKeys,
  sanitizeDecimalInput,
  validateDeposit,
  validateTextArea,
  focusFirstInvalidField,
} from "../utils/validators";

const SEVERITY_OPTIONS = [
  "Minor Scuff / Scratch",
  "Moderate Damage",
  "Severe / Missing Parts",
];

/**
 * Modal for lenders to submit a manual damage report with incident severity,
 * description, estimated repair cost, and up to 4 camera-captured or uploaded photos.
 */
function ReportDamageModal({ booking, onClose, onSubmitted }) {
  const [damageSeverity, setDamageSeverity] = useState("Moderate Damage");
  const [damageDesc, setDamageDesc] = useState("");
  const [damageCost, setDamageCost] = useState("");
  const [damagePhotos, setDamagePhotos] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});

  if (!booking) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    const nextErrors = {
      damageDesc: validateTextArea(damageDesc, { label: "Damage description", required: true, maxLength: 500 }),
      damageCost: validateDeposit(damageCost, { label: "Estimated repair cost" }),
    };
    setFieldErrors(nextErrors);
    if (Object.values(nextErrors).some(Boolean)) {
      focusFirstInvalidField(nextErrors, [
        ["damageDesc", "damage-report-desc"],
        ["damageCost", "damage-report-cost"],
      ]);
      return;
    }

    try {
      setSubmitting(true);
      setError("");

      const uploadedUrls = [];
      const formData = new FormData();

      for (const item of damagePhotos) {
        const fileObj = item instanceof File ? item : item.file;
        if (fileObj) {
          formData.append("files", fileObj);
          const publicUrl = await uploadImageToStorage(
            `damage/${booking.bookingId}`,
            fileObj
          );
          uploadedUrls.push(publicUrl);
        }
      }

      const fullDesc = `[Severity: ${damageSeverity}] ${damageDesc.trim()}`;
      formData.append("bookingId", String(booking.bookingId));
      formData.append("damageDescription", fullDesc);
      formData.append("damageCost", String(Number(damageCost) || 0));
      formData.append("claimedAmount", String(Number(damageCost) || 0));
      formData.append("status", "PENDING");
      if (uploadedUrls.length > 0) {
        formData.append("imageUrl", uploadedUrls[0]);
        formData.append("evidencePhotos", JSON.stringify(uploadedUrls));
      }

      const saved = await createDamageReport(formData);
      onSubmitted?.(saved);
    } catch (err) {
      console.error("Failed to submit damage report:", err);
      setError(
        getApiErrorMessage(err, "Unable to submit damage report. Please try again.")
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="modal-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose?.();
      }}
    >
      <div className="modal-card innovative" style={{ maxWidth: "560px" }}>
        <button
          type="button"
          className="modal-close-btn"
          onClick={onClose}
          disabled={submitting}
          title="Close dialog"
        >
          <IconX size={16} />
        </button>

        <div className="modal-header-with-badge">
          <div className="modal-icon-badge danger">
            <IconAlertTriangle size={22} />
          </div>
          <div className="modal-header-text">
            <h2>Report Item Damage</h2>
            <p>
              Booking #{booking.bookingId} •{" "}
              {booking.item?.itemName || `Item #${booking.itemId}`}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} style={{ display: "grid", gap: "14px", marginTop: "12px" }}>
          <div className="form-group">
            <label>Incident Severity</label>
            <div className="quick-chips-row">
              {SEVERITY_OPTIONS.map((sev) => (
                <button
                  key={sev}
                  type="button"
                  className={`quick-chip-btn ${damageSeverity === sev ? "active" : ""}`}
                  onClick={() => setDamageSeverity(sev)}
                  disabled={submitting}
                >
                  {sev}
                </button>
              ))}
            </div>
          </div>

          <div className="form-group">
            <label htmlFor="damage-report-desc">Damage Description</label>
            <textarea
              id="damage-report-desc"
              maxLength={500}
              value={damageDesc}
              onChange={(e) => {
                const val = e.target.value;
                setDamageDesc(val);
                if (fieldErrors.damageDesc) {
                  setFieldErrors((p) => ({
                    ...p,
                    damageDesc: validateTextArea(val, { label: "Damage description", required: true, maxLength: 500 }),
                  }));
                }
              }}
              onBlur={(e) =>
                setFieldErrors((p) => ({
                  ...p,
                  damageDesc: validateTextArea(e.target.value, { label: "Damage description", required: true, maxLength: 500 }),
                }))
              }
              aria-invalid={Boolean(fieldErrors.damageDesc)}
              aria-describedby={fieldErrors.damageDesc ? "damage-report-desc-error" : undefined}
              placeholder="Describe the condition, defects, or missing accessories..."
              rows={3}
              disabled={submitting}
            />
            <span className="field-counter">{damageDesc.length}/500</span>
            {fieldErrors.damageDesc && (
              <span id="damage-report-desc-error" className="field-error">
                {fieldErrors.damageDesc}
              </span>
            )}
          </div>

          <div className="form-group">
            <label htmlFor="damage-report-cost">Estimated Repair / Compensation Cost (₹)</label>
            <input
              id="damage-report-cost"
              type="text"
              inputMode="decimal"
              value={damageCost}
              onKeyDown={blockInvalidNumberKeys}
              onChange={(e) => {
                const val = sanitizeDecimalInput(e.target.value);
                setDamageCost(val);
                if (fieldErrors.damageCost) {
                  setFieldErrors((p) => ({
                    ...p,
                    damageCost: validateDeposit(val, { label: "Estimated repair cost" }),
                  }));
                }
              }}
              onBlur={(e) =>
                setFieldErrors((p) => ({
                  ...p,
                  damageCost: validateDeposit(e.target.value, { label: "Estimated repair cost" }),
                }))
              }
              aria-invalid={Boolean(fieldErrors.damageCost)}
              aria-describedby={fieldErrors.damageCost ? "damage-report-cost-error" : undefined}
              placeholder="e.g. 500"
              disabled={submitting}
            />
            {fieldErrors.damageCost && (
              <span id="damage-report-cost-error" className="field-error">
                {fieldErrors.damageCost}
              </span>
            )}
          </div>

          <div
            style={{
              padding: "12px",
              borderRadius: "10px",
              background: "var(--bg-surface-subtle)",
              border: "1px solid var(--border)",
            }}
          >
            <ImageCaptureUploader
              maxFiles={4}
              files={damagePhotos}
              onChange={setDamagePhotos}
              label="Damage Evidence Photos (up to 4)"
              hint="Take live camera photos or choose files"
              disabled={submitting}
            />
          </div>

          {error && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                color: "var(--error-text)",
                fontSize: "13px",
                background: "var(--error-bg)",
                border: "1px solid var(--error-border)",
                padding: "8px 12px",
                borderRadius: "8px",
              }}
            >
              <IconAlertTriangle size={16} />
              <span>{error}</span>
            </div>
          )}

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
              type="submit"
              className="workflow-button danger-solid"
              disabled={submitting || !damageDesc.trim()}
            >
              {submitting ? "Uploading & Submitting..." : "Submit Report"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default ReportDamageModal;
