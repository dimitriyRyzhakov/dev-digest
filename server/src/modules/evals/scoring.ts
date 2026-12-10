import type { AgentEvalMetrics, EvalCaseOutcome, EvalExpectation } from '@devdigest/shared';

/**
 * Mechanical eval scoring (AC-24..AC-30). Pure and deterministic: no I/O, no
 * LLM, no clock. Only contract types are imported.
 */

export interface ScoringFinding {
  file: string;
  start_line: number;
  end_line: number;
}

export interface ScoringDropped<F extends ScoringFinding = ScoringFinding> {
  finding: F;
  reason?: string;
}

export interface CaseScore {
  outcome: EvalCaseOutcome;
  matched: EvalExpectation[];
  missed: EvalExpectation[];
  violated: EvalExpectation[];
  /** Total `must_find` expectations of the case. */
  must_find_total: number;
  /** Grounded findings matching any `must_find` expectation (duplicates count). */
  tp_findings: number;
  /** Grounded findings matching any `must_not_flag` expectation. */
  must_not_flag_hits: number;
  /** Grounded findings matching no expectation. */
  unlabeled: number;
  grounded: number;
  dropped: number;
}

export interface AggregateCaseInput {
  score: CaseScore | null;
  errored: boolean;
  cost_usd?: number | null;
}

export interface AggregateResult {
  metrics: AgentEvalMetrics;
  /** `null` = unknown (some scored case has no cost). */
  cost_usd: number | null;
}

/** Closed ranges `[start,end]` on the same file share at least one line. */
export function overlaps(
  a: { file: string; start_line: number; end_line: number },
  b: { file: string; start_line: number; end_line: number },
): boolean {
  return a.file === b.file && a.start_line <= b.end_line && b.start_line <= a.end_line;
}

export function scoreCase(
  expectations: readonly EvalExpectation[],
  grounded: readonly ScoringFinding[],
  dropped: readonly unknown[],
): CaseScore {
  const mustFind = expectations.filter((e) => e.kind === 'must_find');
  const mustNot = expectations.filter((e) => e.kind === 'must_not_flag');

  const matched = mustFind.filter((e) => grounded.some((f) => overlaps(f, e)));
  const missed = mustFind.filter((e) => !grounded.some((f) => overlaps(f, e)));
  const violated = mustNot.filter((e) => grounded.some((f) => overlaps(f, e)));

  let tp = 0;
  let hits = 0;
  let unlabeled = 0;
  for (const f of grounded) {
    const isTp = mustFind.some((e) => overlaps(f, e));
    const isHit = mustNot.some((e) => overlaps(f, e));
    if (isTp) tp += 1;
    if (isHit) hits += 1;
    if (!isTp && !isHit) unlabeled += 1;
  }

  return {
    outcome: missed.length === 0 && violated.length === 0 ? 'passed' : 'failed',
    matched,
    missed,
    violated,
    must_find_total: mustFind.length,
    tp_findings: tp,
    must_not_flag_hits: hits,
    unlabeled,
    grounded: grounded.length,
    dropped: dropped.length,
  };
}

function ratio(num: number, den: number): number | undefined {
  return den === 0 ? undefined : num / den;
}

/**
 * Errored cases are excluded from every denominator. Cost: unknown (`null`)
 * when any non-errored case has no cost; errored cases add their cost when
 * known and nothing otherwise.
 */
export function aggregateRun(cases: readonly AggregateCaseInput[]): AggregateResult {
  let mustFindTotal = 0;
  let matched = 0;
  let tp = 0;
  let hits = 0;
  let unlabeled = 0;
  let grounded = 0;
  let dropped = 0;
  let passed = 0;
  let scored = 0;
  let errored = 0;
  let cost: number | null = 0;

  for (const c of cases) {
    if (c.errored || c.score === null) {
      errored += 1;
      if (cost !== null && typeof c.cost_usd === 'number') cost += c.cost_usd;
      continue;
    }
    const s = c.score;
    scored += 1;
    if (s.outcome === 'passed') passed += 1;
    mustFindTotal += s.must_find_total;
    matched += s.matched.length;
    tp += s.tp_findings;
    hits += s.must_not_flag_hits;
    unlabeled += s.unlabeled;
    grounded += s.grounded;
    dropped += s.dropped;
    if (typeof c.cost_usd === 'number') {
      if (cost !== null) cost += c.cost_usd;
    } else {
      cost = null;
    }
  }

  return {
    metrics: {
      recall: ratio(matched, mustFindTotal),
      precision: ratio(tp, tp + hits),
      grounding_pass_rate: ratio(grounded, grounded + dropped),
      invalid_citations: dropped,
      unlabeled,
      cases_passed: passed,
      cases_scored: scored,
      cases_errored: errored,
    },
    cost_usd: cost,
  };
}
