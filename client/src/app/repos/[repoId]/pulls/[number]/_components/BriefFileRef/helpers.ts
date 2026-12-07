/** Pure helpers for the PR Brief file references (risks and Review focus items). */

/** `file` or `file:line` — the text the brief shows for a reference. */
export function formatRef(file: string, line: number | null): string {
  return line != null ? `${file}:${line}` : file;
}

/**
 * Where a click on a brief reference goes: the Files changed tab for a file of
 * the PR, GitHub for a file only the blast map names (AC-13, AC-14).
 */
export function targetOf(file: string, prFiles: ReadonlySet<string>): "diff" | "github" {
  return prFiles.has(file) ? "diff" : "github";
}
