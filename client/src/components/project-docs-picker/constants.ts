import type { DocCategory } from "@devdigest/shared";

/** Category badge colours; the badge always shows the category as text too. */
export const CATEGORY_COLORS: Record<DocCategory, { color: string; bg: string }> = {
  specs: { color: "var(--accent-text)", bg: "var(--accent-bg)" },
  docs: { color: "var(--ok)", bg: "var(--ok-bg)" },
  insights: { color: "var(--warn)", bg: "var(--warn-bg)" },
  other: { color: "var(--text-secondary)", bg: "var(--bg-hover)" },
};

/** Preview modal width (px). */
export const PREVIEW_WIDTH = 820;
