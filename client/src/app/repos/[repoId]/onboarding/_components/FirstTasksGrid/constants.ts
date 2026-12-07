import type { TourComplexity } from "@devdigest/shared";

/** Badge colours per complexity; the badge text always names the level too. */
export const COMPLEXITY_TONE: Record<TourComplexity, { c: string; bg: string }> = {
  low: { c: "var(--ok)", bg: "var(--ok-bg)" },
  medium: { c: "var(--warn)", bg: "var(--warn-bg)" },
  high: { c: "var(--crit)", bg: "var(--crit-bg)" },
};
