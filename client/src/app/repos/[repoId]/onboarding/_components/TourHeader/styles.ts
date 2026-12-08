import type { CSSProperties } from "react";

export const s = {
  root: { display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16, flexWrap: "wrap" } satisfies CSSProperties,
  /* flex-basis 360px: when the title column and the actions do not both fit,
     the actions wrap below the title instead of squeezing it into a narrow column. */
  titleCol: { flex: "1 1 360px", minWidth: 0, display: "flex", flexDirection: "column", gap: 6 } satisfies CSSProperties,
  title: {
    margin: 0,
    fontSize: 28,
    fontWeight: 700,
    letterSpacing: "-0.02em",
    color: "var(--text-primary)",
    // Break only a word too long for the line (a long repo name), never mid-word otherwise.
    overflowWrap: "break-word",
  } satisfies CSSProperties,
  accent: { color: "var(--accent-text)" } satisfies CSSProperties,
  meta: { margin: 0, fontSize: 13.5, color: "var(--text-muted)" } satisfies CSSProperties,
  dropped: { margin: 0, fontSize: 12.5, color: "var(--warn)" } satisfies CSSProperties,
  actions: { display: "flex", gap: 10, flexShrink: 0 } satisfies CSSProperties,
} as const;
