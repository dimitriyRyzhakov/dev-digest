import type { CSSProperties } from "react";

// Long paths are cut at the START so `file.ts:12` stays visible; the full
// reference is in `title` and the accessible name (client INSIGHTS 2026-11-25).
// inline-block: an inline <a> ignores overflow/ellipsis; the box shrink-wraps the
// text, so the start is cut only when the container is narrower than the path.
const ref: CSSProperties = {
  display: "inline-block",
  verticalAlign: "bottom",
  minWidth: 0,
  maxWidth: "100%",
  overflow: "hidden",
  whiteSpace: "nowrap",
  textOverflow: "ellipsis",
  direction: "rtl",
  textAlign: "left",
  color: "var(--accent-text)",
  fontSize: 12,
  background: "none",
  border: 0,
  padding: 0,
  cursor: "pointer",
  textDecoration: "none",
};

export const s = {
  ref,
  plain: { ...ref, color: "var(--text-muted)", cursor: "default" } satisfies CSSProperties,
} as const;
