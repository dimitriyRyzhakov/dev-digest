import type { CSSProperties } from "react";

export const s = {
  section: {
    borderTop: "1px solid var(--border)",
    paddingTop: 12,
    display: "flex",
    flexDirection: "column",
    gap: 10,
  } satisfies CSSProperties,
  toggle: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: 0,
    background: "transparent",
    border: 0,
    cursor: "pointer",
    color: "var(--text-muted)",
    fontSize: 11.5,
    fontWeight: 600,
    letterSpacing: "0.06em",
    textTransform: "uppercase",
  } satisfies CSSProperties,
  list: {
    listStyle: "none",
    margin: 0,
    padding: 0,
    display: "flex",
    flexDirection: "column",
    gap: 10,
  } satisfies CSSProperties,
  item: { display: "flex", flexDirection: "column", gap: 2, fontSize: 13 } satisfies CSSProperties,
  title: { color: "var(--text-primary)" } satisfies CSSProperties,
  number: { color: "var(--text-muted)", marginRight: 6 } satisfies CSSProperties,
  byline: { color: "var(--text-muted)", fontSize: 12 } satisfies CSSProperties,
  notes: { color: "var(--text-secondary)", fontSize: 12.5, lineHeight: 1.45 } satisfies CSSProperties,
} as const;
