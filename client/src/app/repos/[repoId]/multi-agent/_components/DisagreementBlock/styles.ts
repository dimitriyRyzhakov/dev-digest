import type { CSSProperties } from "react";

/** Co-located styles for DisagreementBlock. */
export const s = {
  toggle: {
    display: "inline-flex",
    alignItems: "center",
    gap: 10,
    fontSize: 13,
    color: "var(--text-secondary)",
    cursor: "pointer",
  } satisfies CSSProperties,
  empty: { margin: 0, fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  list: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  card: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-elevated)",
    overflowX: "auto",
  } satisfies CSSProperties,
  head: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    flexWrap: "wrap",
    padding: "11px 14px",
    borderBottom: "1px solid var(--border)",
  } satisfies CSSProperties,
  headIcon: { color: "var(--text-muted)", flexShrink: 0 } satisfies CSSProperties,
  location: { fontSize: 12.5, overflowWrap: "anywhere" } satisfies CSSProperties,
  title: { fontSize: 13.5, fontWeight: 600, overflowWrap: "anywhere" } satisfies CSSProperties,
  takes: (count: number): CSSProperties => ({
    display: "grid",
    gridTemplateColumns: `repeat(${count}, minmax(140px, 1fr))`,
    // The gap shows the background as hairlines between the cells.
    gap: 1,
    background: "var(--border)",
  }),
  take: { padding: "11px 14px", background: "var(--bg-elevated)", minWidth: 0 } satisfies CSSProperties,
  agent: { fontSize: 12.5, fontWeight: 600, color: "var(--text-secondary)", overflowWrap: "anywhere" } satisfies CSSProperties,
  verdict: { display: "flex", alignItems: "center", gap: 7, marginTop: 5, fontSize: 12.5, fontWeight: 600 } satisfies CSSProperties,
  dot: (color: string): CSSProperties => ({ width: 7, height: 7, borderRadius: 99, flexShrink: 0, background: color }),
  note: { marginTop: 5, fontSize: 12.5, lineHeight: 1.45, color: "var(--text-muted)", overflowWrap: "anywhere" } satisfies CSSProperties,
} as const;
