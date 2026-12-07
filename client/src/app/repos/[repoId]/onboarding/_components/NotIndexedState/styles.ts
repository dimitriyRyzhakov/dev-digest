import type { CSSProperties } from "react";

export const s = {
  root: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    textAlign: "center",
    gap: 8,
    padding: "60px 28px",
  } satisfies CSSProperties,
  icon: {
    width: 44,
    height: 44,
    display: "grid",
    placeItems: "center",
    borderRadius: 10,
    marginBottom: 8,
    background: "var(--bg-elevated)",
    border: "1px solid var(--border)",
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  title: { margin: 0, fontSize: 15, fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
  body: { margin: 0, maxWidth: 380, fontSize: 14, lineHeight: 1.5, color: "var(--text-secondary)" } satisfies CSSProperties,
  actions: { display: "flex", gap: 10, marginTop: 12 } satisfies CSSProperties,
  error: { margin: 0, fontSize: 12.5, color: "var(--crit)" } satisfies CSSProperties,
} as const;
