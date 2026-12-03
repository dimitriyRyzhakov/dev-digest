import type { CSSProperties } from "react";

export const s = {
  // 1 / 2 / 1 layout: verdict row, Intent | Blast columns, description.
  root: {
    display: "flex",
    flexDirection: "column",
    gap: 20,
  } satisfies CSSProperties,
  // auto-fit: two equal columns on wide containers, one column below ~860px;
  // a lone card spans the whole row. min() keeps a narrow container from
  // overflowing; minWidth 0 on the cells keeps long paths from widening a
  // track (client INSIGHTS 2026-11-24).
  columns: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(min(420px, 100%), 1fr))",
    gap: 20,
    alignItems: "start",
  } satisfies CSSProperties,
  column: {
    minWidth: 0,
  } satisfies CSSProperties,
  descriptionBox: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-elevated)",
    padding: 18,
    fontSize: 14,
    color: "var(--text-secondary)",
    whiteSpace: "pre-wrap",
    lineHeight: 1.55,
  } satisfies CSSProperties,
} as const;
