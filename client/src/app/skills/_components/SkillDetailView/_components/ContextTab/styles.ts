import type { CSSProperties } from "react";

/** Co-located styles for the skill ContextTab (skill editor design). */
export const s = {
  wrap: { maxWidth: 1060 } satisfies CSSProperties,
  h2: { fontSize: 18, fontWeight: 700, margin: "0 0 6px" } satisfies CSSProperties,
  note: { fontSize: 13, color: "var(--text-secondary)", margin: "0 0 12px" } satisfies CSSProperties,
  error: { fontSize: 13, color: "var(--danger, var(--warn))", margin: "0 0 10px" } satisfies CSSProperties,
  serialize: { marginTop: 20 } satisfies CSSProperties,
  serializeBox: {
    margin: "8px 0 0",
    padding: "14px 16px",
    borderRadius: 8,
    border: "1px solid var(--border)",
    background: "var(--bg-surface)",
    fontSize: 12.5,
    lineHeight: 1.7,
    color: "var(--text-secondary)",
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
} as const;
