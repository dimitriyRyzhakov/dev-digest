/**
 * Response size budget. Target ≤ ~3k tokens per tool response; the hard cap is
 * MAX_CHARS. Formatters reserve room for their fixed lines (header, wrapper,
 * footer) and let `applyBudget` drop tail items that do not fit.
 */

export const MAX_CHARS = 12_000;

/** Room kept for the "N more omitted …" line a formatter may add. */
export const OMITTED_LINE_RESERVE = 120;

export interface BudgetResult {
  kept: string[];
  /** Items dropped because they did not fit. */
  dropped: number;
}

/**
 * Keep items in order while `available` characters last (each item costs its
 * length + 1 for the joining newline). Stops at the first item that does not
 * fit, so the kept list stays a prefix of the sorted input.
 */
export function applyBudget(items: readonly string[], available: number): BudgetResult {
  const kept: string[] = [];
  let used = 0;
  for (const item of items) {
    const cost = item.length + 1;
    if (used + cost > available) break;
    kept.push(item);
    used += cost;
  }
  return { kept, dropped: items.length - kept.length };
}

/** Characters taken by `lines.join('\n')` plus the newline that joins it to the next block. */
export function linesCost(lines: readonly string[]): number {
  return lines.reduce((sum, line) => sum + line.length + 1, 0);
}
