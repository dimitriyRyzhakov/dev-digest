import type { CSSProperties } from "react";

export type Tone = "info" | "warn" | "crit";

export const s = {
  stack: { display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
  banner: (tone: Tone): CSSProperties => ({
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "10px 14px",
    borderRadius: 8,
    border: `1px solid var(--${tone})`,
    background: `var(--${tone}-bg)`,
    color: "var(--text-primary)",
    fontSize: 13.5,
  }),
  icon: { flexShrink: 0 } satisfies CSSProperties,
  text: { flex: 1, minWidth: 0, overflowWrap: "anywhere" } satisfies CSSProperties,
} as const;
