import type { CSSProperties } from "react";

/** Co-located styles for ProjectContextView: doc list column + preview pane. */
export const s = {
  frame: { display: "flex", height: "100%", minHeight: 0 } satisfies CSSProperties,
  side: (narrow: boolean): CSSProperties => ({
    width: narrow ? 320 : "100%",
    maxWidth: narrow ? 320 : 760,
    flexShrink: 0,
    display: "flex",
    flexDirection: "column",
    minHeight: 0,
    borderRight: narrow ? "1px solid var(--border)" : "none",
    padding: narrow ? 0 : "0 0 24px",
  }),
  sideHead: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    padding: "16px 16px 10px",
  } satisfies CSSProperties,
  heading: {
    margin: 0,
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  error: { margin: "0 16px 10px", fontSize: 12.5, color: "var(--danger, var(--warn))" } satisfies CSSProperties,
  main: { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", minHeight: 0 } satisfies CSSProperties,
} as const;
