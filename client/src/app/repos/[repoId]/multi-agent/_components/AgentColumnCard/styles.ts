import type { CSSProperties } from "react";
import { agentTint } from "../../helpers";

/** Co-located styles for AgentColumnCard. */
export const s = {
  card: (color: string): CSSProperties => ({
    flex: "1 1 0",
    minWidth: 230,
    display: "flex",
    flexDirection: "column",
    borderStyle: "solid",
    borderWidth: "2px 1px 1px",
    borderColor: `${color} var(--border) var(--border)`,
    borderRadius: 8,
    background: "var(--bg-elevated)",
    overflow: "hidden",
  }),
  head: {
    display: "flex",
    alignItems: "flex-start",
    gap: 10,
    padding: "12px 12px 10px",
    borderBottom: "1px solid var(--border)",
  } satisfies CSSProperties,
  icon: (color: string): CSSProperties => ({
    width: 28,
    height: 28,
    borderRadius: 6,
    flexShrink: 0,
    display: "grid",
    placeItems: "center",
    color,
    background: agentTint(color),
  }),
  headMain: { flex: 1, minWidth: 0 } satisfies CSSProperties,
  name: { fontSize: 13.5, fontWeight: 600, overflowWrap: "anywhere" } satisfies CSSProperties,
  status: { padding: 0, marginTop: 2 } satisfies CSSProperties,
  meta: { fontSize: 12, color: "var(--text-muted)", marginTop: 2 } satisfies CSSProperties,
  body: { flex: 1, display: "flex", flexDirection: "column", gap: 8, padding: 12 } satisfies CSSProperties,
  error: {
    margin: 0,
    fontSize: 13,
    lineHeight: 1.5,
    color: "var(--crit)",
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
  muted: { margin: 0, fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
  finding: (sevColor: string): CSSProperties => ({
    borderLeft: `2px solid ${sevColor}`,
    borderRadius: 6,
    padding: "9px 10px",
    background: "var(--bg-surface)",
  }),
  findingTitle: { marginTop: 6, fontSize: 13, fontWeight: 600, overflowWrap: "anywhere" } satisfies CSSProperties,
  location: { marginTop: 4, fontSize: 11.5, color: "var(--text-muted)", overflowWrap: "anywhere" } satisfies CSSProperties,
  footer: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "6px 12px 6px 4px",
    borderTop: "1px solid var(--border)",
  } satisfies CSSProperties,
} as const;
