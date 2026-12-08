import type { CSSProperties } from "react";

export const s = {
  list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
  row: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "10px 14px",
    borderRadius: 8,
    background: "var(--bg-elevated)",
    minWidth: 0,
  } satisfies CSSProperties,
  icon: { flexShrink: 0, color: "var(--text-muted)" } satisfies CSSProperties,
  text: { flex: 1, minWidth: 0, fontSize: 13.5, lineHeight: 1.5, overflowWrap: "anywhere" } satisfies CSSProperties,
  path: { color: "var(--text-primary)" } satisfies CSSProperties,
  reason: { color: "var(--text-secondary)" } satisfies CSSProperties,
} as const;
