import type { CSSProperties } from "react";

export const s = {
  list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 14 } satisfies CSSProperties,
  row: { display: "flex", alignItems: "flex-start", gap: 12, minWidth: 0 } satisfies CSSProperties,
  num: {
    flexShrink: 0,
    width: 24,
    height: 24,
    display: "grid",
    placeItems: "center",
    borderRadius: "50%",
    fontSize: 12,
    fontWeight: 700,
    background: "var(--accent-bg)",
    color: "var(--accent-text)",
  } satisfies CSSProperties,
  text: { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4, overflowWrap: "anywhere" } satisfies CSSProperties,
  path: { fontSize: 13.5, color: "var(--text-primary)" } satisfies CSSProperties,
  why: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
