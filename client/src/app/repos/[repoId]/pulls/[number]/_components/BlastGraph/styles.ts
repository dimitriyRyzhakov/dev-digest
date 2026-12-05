import type { CSSProperties } from "react";

export const s = {
  wrap: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  scroller: { overflowX: "auto" } satisfies CSSProperties,
  /** Drawn at its layout size (scale 1) — no `maxWidth: 100%`, which shrank the text. */
  svg: { display: "block", flexShrink: 0 } satisfies CSSProperties,
  label: { fontSize: 11, fontFamily: "var(--font-mono)" } satisfies CSSProperties,
  empty: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  legend: {
    display: "flex",
    flexWrap: "wrap",
    gap: 14,
    listStyle: "none",
    margin: 0,
    padding: 0,
    fontSize: 12,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  legendItem: { display: "inline-flex", alignItems: "center", gap: 6 } satisfies CSSProperties,
  swatch: (bg: string, border: string): CSSProperties => ({
    width: 12,
    height: 12,
    borderRadius: 3,
    background: bg,
    border: `1px solid ${border}`,
  }),
} as const;
