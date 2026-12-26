import type { CSSProperties } from "react";

/** Co-located styles for MultiAgentResultsView. */
export const s = {
  skeleton: { padding: "28px 32px", display: "flex", flexDirection: "column", gap: 16 } satisfies CSSProperties,
  header: {
    display: "flex",
    flexDirection: "column",
    gap: 12,
    padding: "18px 28px 14px",
    borderBottom: "1px solid var(--border)",
  } satisfies CSSProperties,
  headerRow: { display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" } satisfies CSSProperties,
  title: { margin: 0, fontSize: 19, fontWeight: 700, letterSpacing: "-0.02em" } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  modes: {
    marginLeft: "auto",
    display: "flex",
    gap: 2,
    padding: 2,
    border: "1px solid var(--border)",
    borderRadius: 8,
  } satisfies CSSProperties,
  prTitle: { fontSize: 14, fontWeight: 600, minWidth: 0, overflowWrap: "anywhere" } satisfies CSSProperties,
  meta: {
    marginLeft: "auto",
    display: "inline-flex",
    alignItems: "center",
    gap: 7,
    fontSize: 13,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  metaIcon: { color: "var(--accent)" } satisfies CSSProperties,
  body: { padding: "20px 28px 44px", display: "flex", flexDirection: "column", gap: 28 } satisfies CSSProperties,
  columns: { display: "flex", alignItems: "stretch", gap: 12, overflowX: "auto" } satisfies CSSProperties,
} as const;
