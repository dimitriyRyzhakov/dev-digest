import type { CSSProperties } from "react";

/** Co-located styles for AgentTabPanel. */
export const s = {
  root: { display: "flex", flexDirection: "column", gap: 10, maxWidth: 760 } satisfies CSSProperties,
  summaryCard: (color: string): CSSProperties => ({
    display: "flex",
    alignItems: "flex-start",
    gap: 14,
    padding: 16,
    marginBottom: 8,
    borderStyle: "solid",
    borderWidth: "1px 1px 1px 3px",
    borderColor: `var(--border) var(--border) var(--border) ${color}`,
    borderRadius: 8,
    background: "var(--bg-elevated)",
  }),
  main: { flex: 1, minWidth: 0 } satisfies CSSProperties,
  nameRow: { display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" } satisfies CSSProperties,
  name: { fontSize: 14.5, fontWeight: 600 } satisfies CSSProperties,
  summary: {
    margin: "5px 0 0",
    fontSize: 13.5,
    lineHeight: 1.5,
    color: "var(--text-secondary)",
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
  error: {
    margin: "5px 0 0",
    fontSize: 13.5,
    lineHeight: 1.5,
    color: "var(--crit)",
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
  side: { display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4, flexShrink: 0 } satisfies CSSProperties,
  meta: { fontSize: 12, color: "var(--text-muted)", paddingRight: 9 } satisfies CSSProperties,
  muted: { margin: 0, fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
