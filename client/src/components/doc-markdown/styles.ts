import type { CSSProperties } from "react";

/** Co-located styles for DocMarkdown. */
export const s = {
  root: { fontSize: 14, lineHeight: 1.6, color: "var(--text-secondary)", overflowWrap: "anywhere" } satisfies CSSProperties,
  p: { margin: "0 0 10px" } satisfies CSSProperties,
  code: {
    fontSize: "0.92em",
    padding: "1px 6px",
    borderRadius: 4,
    background: "var(--bg-hover)",
    color: "var(--accent-text)",
  } satisfies CSSProperties,
  codeAccent: {
    fontSize: "0.92em",
    padding: "1px 6px",
    borderRadius: 4,
    background: "var(--accent-bg)",
    color: "var(--accent)",
  } satisfies CSSProperties,
  pre: {
    margin: "0 0 12px",
    padding: 12,
    borderRadius: 8,
    background: "var(--bg-surface)",
    border: "1px solid var(--border)",
    overflowX: "auto",
  } satisfies CSSProperties,
  link: { color: "var(--accent-text)", textDecoration: "underline" } satisfies CSSProperties,
  image: { color: "var(--text-secondary)" } satisfies CSSProperties,
} as const;
