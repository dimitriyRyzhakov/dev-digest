import type { CSSProperties } from "react";

export const s = {
  card: {
    border: "1px solid var(--border)",
    borderRadius: 10,
    background: "var(--bg-elevated)",
    padding: 18,
    display: "flex",
    flexDirection: "column",
    gap: 12,
  } satisfies CSSProperties,
  label: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    fontSize: 11.5,
    fontWeight: 600,
    letterSpacing: "0.06em",
    textTransform: "uppercase",
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  count: {
    padding: "1px 7px",
    borderRadius: 6,
    background: "var(--accent-bg, var(--bg-hover))",
    color: "var(--accent-text)",
    letterSpacing: 0,
  } satisfies CSSProperties,
  // <ol> keeps the stored order semantic; the visible marker is FOCUS_BULLET.
  list: {
    listStyle: "none",
    margin: 0,
    padding: 0,
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr)",
    gap: 10,
  } satisfies CSSProperties,
  item: {
    minWidth: 0,
    display: "flex",
    alignItems: "baseline",
    gap: 8,
    fontSize: 13,
    lineHeight: 1.5,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  bullet: { color: "var(--accent-text)", fontSize: 10, flexShrink: 0 } satisfies CSSProperties,
  line: { minWidth: 0, flex: 1, overflowWrap: "anywhere" } satisfies CSSProperties,
  dash: { color: "var(--text-muted)" } satisfies CSSProperties,
  empty: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
