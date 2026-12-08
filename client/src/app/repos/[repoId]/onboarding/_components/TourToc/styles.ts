import type { CSSProperties } from "react";

export const s = {
  nav: { position: "sticky", top: 24 } satisfies CSSProperties,
  title: {
    margin: "0 0 12px",
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 2 } satisfies CSSProperties,
  link: (current: boolean): CSSProperties => ({
    display: "block",
    padding: "6px 12px",
    fontSize: 13.5,
    textDecoration: "none",
    borderLeft: `2px solid ${current ? "var(--accent)" : "transparent"}`,
    color: current ? "var(--text-primary)" : "var(--text-secondary)",
    fontWeight: current ? 600 : 400,
  }),
} as const;
