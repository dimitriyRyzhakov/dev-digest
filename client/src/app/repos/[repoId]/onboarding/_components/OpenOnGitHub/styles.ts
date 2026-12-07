import type { CSSProperties } from "react";

export const s = {
  link: {
    flexShrink: 0,
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: "4px 10px",
    fontSize: 12.5,
    fontWeight: 500,
    borderRadius: 6,
    border: "1px solid var(--border-strong)",
    color: "var(--text-primary)",
    textDecoration: "none",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
} as const;
