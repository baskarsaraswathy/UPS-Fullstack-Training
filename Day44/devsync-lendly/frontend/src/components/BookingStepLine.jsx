import React from "react";
import { IconCheck } from "./Icons";

const STEPS = [
  "Requested",
  "Approved",
  "Paid",
  "Picked up",
  "Returned",
  "Reviewed",
];

function getStepIndex(status, reviewed, hasOpenClaim) {
  const s = String(status || "").toUpperCase();
  if (s === "REQUESTED" || s === "PENDING") return 0;
  if (s === "APPROVED") return 1;
  if (s === "PAID" || s === "CONFIRMED" || s === "BOOKED") return 2;
  if (s === "IN_USE" || s === "ACTIVE" || s === "PICKED_UP") return 3;
  if (s === "DAMAGE_CLAIMED" || hasOpenClaim) return 4;
  if (s === "RETURNED" || s === "RETURN_INITIATED") return reviewed ? 6 : 5;
  if (s === "COMPLETED") return reviewed ? 6 : 5;
  return 0;
}

export function BookingStepLine({
  status,
  reviewed = false,
  hasClaim = false,
  claimStatus = null,
}) {
  const upper = String(status || "").toUpperCase();
  if (upper === "REJECTED" || upper === "CANCELLED") {
    return null;
  }

  const normalizedClaim = String(claimStatus || "").toUpperCase();
  const hasOpenClaim =
    upper === "DAMAGE_CLAIMED" ||
    ["PENDING", "UNDER_REVIEW"].includes(normalizedClaim) ||
    Boolean(hasClaim && !["APPROVED", "PARTIALLY_APPROVED", "REJECTED", "WITHDRAWN"].includes(normalizedClaim));

  const currentIdx = getStepIndex(upper, reviewed, hasOpenClaim);

  return (
    <div className="booking-step-line" aria-label="Booking progress">
      {STEPS.map((label, idx) => {
        const isDone = idx < currentIdx;
        const isCurrent = idx === currentIdx;
        return (
          <div
            key={label}
            className={`booking-step-item ${isDone ? "done" : ""} ${
              isCurrent ? "current" : ""
            }`}
          >
            <span className="booking-step-dot" aria-hidden="true">
              {isDone ? <IconCheck size={10} /> : idx + 1}
            </span>
            <span className="booking-step-label">{label}</span>
          </div>
        );
      })}
      {hasOpenClaim && (
        <span className="booking-step-dispute-badge">
          Dispute open
        </span>
      )}
    </div>
  );
}

export default BookingStepLine;
