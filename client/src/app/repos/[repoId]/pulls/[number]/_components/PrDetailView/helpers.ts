import type { FindingRecord, ReviewRecord } from "@devdigest/shared";

/** Every finding across all review runs, in run order. */
export function collectFindings(runs: ReviewRecord[]): FindingRecord[] {
  return runs.flatMap((r) => r.findings);
}

/** The review produced by a run (for the trace drawer), or undefined. */
export function reviewForRun(runs: ReviewRecord[], runId: string | null): ReviewRecord | undefined {
  return runId ? runs.find((r) => r.run_id === runId) : undefined;
}

/**
 * Query string after setting (or, with `null`, removing) one param.
 * Returns "" or "?a=1&b=2" so it can be appended to a path as is.
 */
export function withSearchParam(current: string, key: string, value: string | null): string {
  return withSearchParams(current, { [key]: value });
}

/** Like `withSearchParam`, for several params at once (`null` removes one). */
export function withSearchParams(current: string, patch: Record<string, string | null>): string {
  const sp = new URLSearchParams(current);
  for (const [key, value] of Object.entries(patch)) {
    if (value == null) sp.delete(key);
    else sp.set(key, value);
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

/** URL patch that opens Files changed on a file (and line); see `diffFocus`. */
export function openFilePatch(file: string, line: number | null): Record<string, string | null> {
  return { tab: "diff", file, line: line != null ? String(line) : null };
}

/** URL patch for a plain tab switch: the file / line focus belongs to one visit of Files changed. */
export function tabPatch(tab: string): Record<string, string | null> {
  return { tab, file: null, line: null };
}

/** File + line to focus in Files changed, read only when `tab=diff`; a bad line reads as null. */
export function diffFocus(
  tab: string,
  file: string | null,
  line: string | null,
): { file: string; line: number | null } | null {
  if (tab !== "diff" || !file) return null;
  const n = line != null && /^\d+$/.test(line) ? Number(line) : NaN;
  return { file, line: Number.isSafeInteger(n) && n > 0 ? n : null };
}
