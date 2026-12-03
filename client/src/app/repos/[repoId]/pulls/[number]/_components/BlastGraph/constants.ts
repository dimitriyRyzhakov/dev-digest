/** SVG geometry of the three-column blast graph (symbols → callers → endpoints / crons).
 *  Sized for the half-width Overview column (~420–560px): total width 428 is drawn
 *  at scale 1 (never shrunk), so the 11px labels stay readable; narrower → scrolls. */
export const GRAPH = {
  nodeWidth: 124,
  nodeHeight: 24,
  rowGap: 8,
  columnGap: 24,
  padding: 4,
  /** Max characters of a node label (~6.6px per 11px mono char in 124 − 16px); full text is in `<title>`. */
  maxLabel: 16,
} as const;

/** Node colours per kind (text / fill / stroke). */
export const NODE_TONE = {
  symbol: { c: "var(--accent-text)", bg: "var(--accent-bg)", stroke: "var(--accent)" },
  caller: { c: "var(--text-secondary)", bg: "var(--bg-hover)", stroke: "var(--border-strong)" },
  endpoint: { c: "var(--info)", bg: "var(--info-bg)", stroke: "var(--info)" },
  cron: { c: "var(--warn)", bg: "var(--warn-bg)", stroke: "var(--warn)" },
} as const;

export const LEGEND_KINDS = ["symbol", "caller", "endpoint", "cron"] as const;
