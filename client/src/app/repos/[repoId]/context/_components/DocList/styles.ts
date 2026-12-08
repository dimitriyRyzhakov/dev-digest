import type { CSSProperties } from "react";

/** Co-located styles for DocList (left column of the Project Context page). */
export const s = {
  list: {
    listStyle: "none",
    margin: 0,
    padding: "4px 8px",
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr)",
    gap: 2,
    flex: 1,
    overflowY: "auto",
  } satisfies CSSProperties,
  row: (active: boolean): CSSProperties => ({
    width: "100%",
    minWidth: 0,
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "7px 10px",
    borderRadius: 6,
    border: "none",
    background: active ? "var(--bg-hover)" : "transparent",
    color: active ? "var(--text-primary)" : "var(--text-secondary)",
    textAlign: "left",
    cursor: "pointer",
  }),
  icon: { flexShrink: 0, color: "var(--text-muted)" } satisfies CSSProperties,
  text: { display: "flex", flexDirection: "column", minWidth: 0, flex: 1 } satisfies CSSProperties,
  name: { fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } satisfies CSSProperties,
  folder: {
    fontSize: 11,
    color: "var(--text-muted)",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  } satisfies CSSProperties,
  footer: {
    padding: "12px 16px",
    borderTop: "1px solid var(--border)",
    fontSize: 12,
    color: "var(--text-muted)",
    display: "grid",
    gap: 2,
  } satisfies CSSProperties,
} as const;
