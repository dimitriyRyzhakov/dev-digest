import type { CSSProperties } from "react";

/** Co-located styles for ProjectContextRow (trace Configuration section). */
export const s = {
  none: { color: "var(--text-muted)" } satisfies CSSProperties,
  list: { listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 4, minWidth: 0 } satisfies CSSProperties,
  item: (skipped: boolean): CSSProperties => ({
    display: "flex",
    flexWrap: "wrap",
    alignItems: "baseline",
    gap: 8,
    minWidth: 0,
    opacity: skipped ? 0.7 : 1,
  }),
  path: { fontSize: 12, color: "var(--text-secondary)", overflowWrap: "anywhere" } satisfies CSSProperties,
  meta: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  warn: { fontSize: 12, color: "var(--warn)" } satisfies CSSProperties,
} as const;
