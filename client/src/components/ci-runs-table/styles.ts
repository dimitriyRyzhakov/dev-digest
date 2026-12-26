import type { CSSProperties } from "react";

const cell: CSSProperties = { padding: "8px 10px", textAlign: "left", fontSize: 13, whiteSpace: "nowrap" };

/** Co-located styles for the CI runs table. */
export const s = {
  scroll: { overflowX: "auto" } satisfies CSSProperties,
  table: { width: "100%", borderCollapse: "collapse" } satisfies CSSProperties,
  cell,
  head: { ...cell, color: "var(--text-muted)", fontWeight: 600 } satisfies CSSProperties,
  row: { borderTop: "1px solid var(--border)" } satisfies CSSProperties,
  link: { color: "var(--accent-text)", textDecoration: "underline" } satisfies CSSProperties,
  errors: {
    marginBottom: 16,
    padding: "10px 14px",
    border: "1px solid var(--crit)",
    borderRadius: 8,
    background: "var(--crit-bg)",
    fontSize: 13,
    lineHeight: 1.5,
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
} as const;
