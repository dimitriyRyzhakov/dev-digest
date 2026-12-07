import type { CSSProperties } from "react";

export const s = {
  code: {
    fontSize: "0.92em",
    padding: "1px 5px",
    borderRadius: 4,
    background: "var(--bg-hover)",
    color: "var(--accent-text)",
  } satisfies CSSProperties,
} as const;
