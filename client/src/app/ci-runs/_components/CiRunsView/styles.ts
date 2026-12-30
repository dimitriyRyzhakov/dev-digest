import type { CSSProperties } from "react";

/** Co-located styles for the CI Runs page. */
export const s = {
  page: { padding: 28, maxWidth: 1200 } satisfies CSSProperties,
  header: { display: "flex", alignItems: "flex-start", marginBottom: 20 } satisfies CSSProperties,
  title: { fontSize: 20, fontWeight: 700, margin: 0 } satisfies CSSProperties,
  subtitle: { fontSize: 13, color: "var(--text-secondary)", margin: "4px 0 0" } satisfies CSSProperties,
  refresh: { marginLeft: "auto" } satisfies CSSProperties,
  filters: { display: "flex", flexWrap: "wrap", gap: 14, marginBottom: 20 } satisfies CSSProperties,
  filter: { width: 260 } satisfies CSSProperties,
  filterLabel: {
    display: "block",
    fontSize: 13,
    fontWeight: 600,
    color: "var(--text-secondary)",
    marginBottom: 8,
  } satisfies CSSProperties,
} as const;
