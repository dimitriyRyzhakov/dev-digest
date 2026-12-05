/**
 * repo-intel — pure Domain rules for the blast facade (M4).
 *
 * The Domain ring may import only vendor/shared, platform/errors, zod and this
 * module's own constants.ts (`domain-pure` in .dependency-cruiser.cjs), so the
 * inputs are declared here as minimal structural types instead of importing
 * ./types.ts. `IndexState` / `BlastCallerRow` / `DegradedReason` from types.ts
 * satisfy them structurally.
 */
import { MAX_CALLERS_PER_SYMBOL } from './constants.js';

/** Same union as `DegradedReason` in ./types.ts. */
export type BlastDegradedReason =
  | 'flag_off'
  | 'index_failed'
  | 'index_partial'
  | 'repo_too_large'
  | 'no_data';

/** The fields of an index-state row that `blastReason` reads. */
export interface BlastIndexStateInput {
  status: 'full' | 'partial' | 'degraded' | 'failed';
  degradedReason?: BlastDegradedReason;
}

/** The fields of a caller row that `capCallersPerSymbol` reads. */
export interface BlastCapRow {
  file: string;
  viaSymbol: string;
  viaFile: string;
  line: number;
  rank: number;
}

/** Where a blast read is served from, and the honest degraded reason (if any). */
export interface BlastDecision {
  source: 'persistent' | 'ripgrep';
  /** Undefined = not degraded (a `full` index). */
  reason?: BlastDegradedReason;
}

/**
 * Pure decision for `getBlastRadius`, from the flag and the ONE index-state
 * read: flag off → `flag_off`; `full` → persistent, not degraded; `partial` →
 * persistent + `index_partial`; `failed` → `index_failed`; `degraded` → its
 * own reason (`repo_too_large`, …) or `no_data`; no row → `no_data`.
 */
export function blastReason(
  flagOn: boolean,
  state: BlastIndexStateInput | null,
): BlastDecision {
  if (!flagOn) return { source: 'ripgrep', reason: 'flag_off' };
  if (!state) return { source: 'ripgrep', reason: 'no_data' };
  switch (state.status) {
    case 'full':
      return { source: 'persistent' };
    case 'partial':
      return { source: 'persistent', reason: 'index_partial' };
    case 'failed':
      return { source: 'ripgrep', reason: 'index_failed' };
    case 'degraded':
      return {
        source: 'ripgrep',
        reason:
          state.degradedReason === 'repo_too_large'
            ? 'repo_too_large'
            : (state.degradedReason ?? 'no_data'),
      };
    default:
      return { source: 'ripgrep', reason: 'no_data' };
  }
}

/**
 * Keep the top `MAX_CALLERS_PER_SYMBOL` callers per changed symbol, keyed by
 * `(viaFile, viaSymbol)`. Order: rank desc, then file, then line (inside a
 * symbol and in the flattened output).
 */
export function capCallersPerSymbol<T extends BlastCapRow>(rows: T[]): T[] {
  const byCaller = (a: T, b: T): number =>
    b.rank - a.rank || a.file.localeCompare(b.file) || a.line - b.line;
  const groups = new Map<string, T[]>();
  for (const r of rows) {
    const key = JSON.stringify([r.viaFile, r.viaSymbol]);
    const arr = groups.get(key);
    if (arr) arr.push(r);
    else groups.set(key, [r]);
  }
  const out: T[] = [];
  for (const group of groups.values()) {
    out.push(...group.sort(byCaller).slice(0, MAX_CALLERS_PER_SYMBOL));
  }
  return out.sort(byCaller);
}
