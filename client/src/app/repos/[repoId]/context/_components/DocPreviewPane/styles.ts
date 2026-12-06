import type { CSSProperties } from "react";

/** Co-located styles for DocPreviewPane (right column of the Project Context page). */
export const s = {
  header: {
    display: "flex",
    alignItems: "center",
    gap: 16,
    padding: "16px 24px",
    borderBottom: "1px solid var(--border)",
    minWidth: 0,
  } satisfies CSSProperties,
  path: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    fontWeight: 600,
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  } satisfies CSSProperties,
  usedBy: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    fontSize: 12.5,
    color: "var(--text-muted)",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  body: { padding: "20px 28px 40px", overflowY: "auto", flex: 1, maxWidth: 900 } satisfies CSSProperties,
  placeholder: { padding: 28, fontSize: 14, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
