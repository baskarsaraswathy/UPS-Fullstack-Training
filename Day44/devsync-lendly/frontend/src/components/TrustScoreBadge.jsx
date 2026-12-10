import React from "react";
import { IconCheck } from "./Icons";
import { getTrustScoreMeta } from "../utils/trustScore";

function TrustScoreBadge({ score, showTier = true, compact = false }) {
  const meta = getTrustScoreMeta(score);

  return (
    <span
      title={`${meta.tier} (${meta.score}/100)`}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "5px",
        padding: compact ? "3px 8px" : "4px 10px",
        borderRadius: "999px",
        background: meta.bg,
        border: `1px solid ${meta.border}`,
        color: meta.color,
        fontSize: compact ? "11.5px" : "12px",
        fontWeight: 700,
        lineHeight: 1.2,
        whiteSpace: "nowrap",
      }}
    >
      <IconCheck size={compact ? 11 : 12} />
      <span>Trust Score: {meta.score}/100</span>
      {showTier && (
        <span style={{ opacity: 0.85, fontWeight: 600 }}>
          • {meta.tier}
        </span>
      )}
    </span>
  );
}

export default TrustScoreBadge;
