import type { CSSProperties } from "react";

/** Co-located styles for the tour page: TOC column + content column. */
export const s = {
  page: { padding: "28px 32px 48px", display: "flex", flexDirection: "column", gap: 16 } satisfies CSSProperties,
  error: { margin: 0, fontSize: 13, color: "var(--crit)" } satisfies CSSProperties,
  layout: {
    display: "grid",
    gridTemplateColumns: "220px minmax(0, 1fr)",
    gap: 40,
    alignItems: "start",
  } satisfies CSSProperties,
  toc: { minWidth: 0, alignSelf: "stretch" } satisfies CSSProperties,
  main: { minWidth: 0, maxWidth: 1040, display: "flex", flexDirection: "column", gap: 20 } satisfies CSSProperties,
} as const;
