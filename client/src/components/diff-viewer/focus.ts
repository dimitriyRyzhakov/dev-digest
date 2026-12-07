/** Deep-link focus for the diff (PR Brief → Files changed): pure helpers. */

/** A file (and optional new-side line) to open and scroll into view. */
export interface DiffFocus {
  file: string;
  line: number | null;
}

/** The focus when it targets this file, else undefined. */
export function focusFor(focus: DiffFocus | null | undefined, path: string): DiffFocus | undefined {
  return focus && focus.file === path ? focus : undefined;
}

/** The diff line is the focused new-side line (deleted lines and hunk headers never are). */
export function isFocusedLine(
  ln: { kind: "add" | "del" | "ctx" | "hunk"; newNo?: number },
  line: number | null | undefined,
): boolean {
  return line != null && (ln.kind === "add" || ln.kind === "ctx") && ln.newNo === line;
}

/** Attribute selector of a new-side line row inside a FileCard (`data-new-line`). */
export function newLineSelector(line: number): string {
  return `[data-new-line="${line}"]`;
}

/** Scroll offset under the sticky PR header (client INSIGHTS 2026-11-28). */
export const FOCUS_SCROLL_MARGIN = "calc(var(--pr-header-h, 0px) + 8px)";
