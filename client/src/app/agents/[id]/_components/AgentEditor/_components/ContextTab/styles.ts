import type { CSSProperties } from "react";

/** Co-located styles for the agent ContextTab (agent editor design). */
export const s = {
  wrap: { maxWidth: 1060 } satisfies CSSProperties,
  h2: { fontSize: 18, fontWeight: 700, margin: "0 0 12px" } satisfies CSSProperties,
  note: { fontSize: 13, color: "var(--text-secondary)", margin: "0 0 10px" } satisfies CSSProperties,
  error: { fontSize: 13, color: "var(--danger, var(--warn))", margin: "0 0 10px" } satisfies CSSProperties,
} as const;
