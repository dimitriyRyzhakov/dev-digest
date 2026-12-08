import type { CSSProperties } from "react";

export const s = {
  root: { display: "flex", flexDirection: "column", gap: 14, minWidth: 0 } satisfies CSSProperties,
  figure: { margin: 0, display: "flex", flexDirection: "column", gap: 10, minWidth: 0 } satisfies CSSProperties,
  // Darker inset panel around the diagram (design 03).
  panel: {
    background: "var(--code-bg)",
    border: "1px solid var(--border)",
    borderRadius: 12,
    padding: "36px 20px",
  } satisfies CSSProperties,
  legend: {
    listStyle: "none",
    margin: 0,
    padding: 0,
    display: "flex",
    flexWrap: "wrap",
    gap: 14,
    fontSize: 11.5,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  legendItem: { display: "inline-flex", alignItems: "center", gap: 6 } satisfies CSSProperties,
  swatch: (n: { fill: string; stroke: string; width: number; dash: string | null }): CSSProperties => ({
    width: 14,
    height: 10,
    borderRadius: 3,
    background: n.fill,
    border: `${Math.max(1, Math.round(n.width))}px ${n.dash ? "dashed" : "solid"} ${n.stroke}`,
  }),
  // Visually hidden, still read by screen readers.
  srOnly: {
    position: "absolute",
    width: 1,
    height: 1,
    padding: 0,
    margin: -1,
    overflow: "hidden",
    clip: "rect(0, 0, 0, 0)",
    whiteSpace: "nowrap",
    border: 0,
  } satisfies CSSProperties,
  row: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, minWidth: 0 } satisfies CSSProperties,
  label: { fontSize: 12.5, color: "var(--text-muted)", marginRight: 4 } satisfies CSSProperties,
} as const;
