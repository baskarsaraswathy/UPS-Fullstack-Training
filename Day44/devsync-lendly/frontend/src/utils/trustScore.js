export const DEFAULT_TRUST_SCORE = 85;

/**
 * Normalizes a user's Trust Score (0-100) and returns display tier & palette metadata.
 */
export function getTrustScoreMeta(rawScore) {
  const numeric = Number(rawScore);
  const score = Number.isFinite(numeric)
    ? Math.max(0, Math.min(100, Math.round(numeric)))
    : DEFAULT_TRUST_SCORE;

  if (score >= 85) {
    return {
      score,
      tier: "Highly Trusted",
      bg: "#dcfce7",
      border: "#86efac",
      color: "#15803d",
      barColor: "#16a34a",
    };
  }

  if (score >= 70) {
    return {
      score,
      tier: "Reliable",
      bg: "#e0f2fe",
      border: "#7dd3fc",
      color: "#0369a1",
      barColor: "#0284c7",
    };
  }

  return {
    score,
    tier: "Needs Attention",
    bg: "#fef3c7",
    border: "#fcd34d",
    color: "#b45309",
    barColor: "#d97706",
  };
}
