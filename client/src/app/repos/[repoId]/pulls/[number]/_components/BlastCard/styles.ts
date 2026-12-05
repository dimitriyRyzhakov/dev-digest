import type { CSSProperties } from "react";

export const s = {
  card: {
    border: "1px solid var(--border)",
    borderRadius: 10,
    background: "var(--bg-elevated)",
    padding: 18,
    display: "flex",
    flexDirection: "column",
    gap: 14,
  } satisfies CSSProperties,
  header: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 12 } satisfies CSSProperties,
  title: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    fontSize: 11.5,
    fontWeight: 600,
    letterSpacing: "0.06em",
    textTransform: "uppercase",
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  stats: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 14,
    fontSize: 12.5,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  stat: { display: "inline-flex", alignItems: "center", gap: 5 } satisfies CSSProperties,
  statValue: { color: "var(--text-primary)", fontWeight: 600 } satisfies CSSProperties,
  toggle: { display: "inline-flex", gap: 4, marginLeft: "auto" } satisfies CSSProperties,
  degraded: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 10 } satisfies CSSProperties,
  muted: { margin: 0, fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  skeleton: { display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
} as const;
