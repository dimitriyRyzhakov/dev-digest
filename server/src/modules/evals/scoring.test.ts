// Covers: scoring.ts — overlap rule, case outcome, run aggregation, determinism, no-LLM purity
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { EvalExpectation } from '@devdigest/shared';
import { aggregateRun, overlaps, scoreCase } from './scoring.js';

const exp = (
  kind: EvalExpectation['kind'],
  file: string,
  start_line: number,
  end_line: number,
): EvalExpectation => ({ kind, file, start_line, end_line });
const f = (file: string, start_line: number, end_line: number) => ({ file, start_line, end_line });

describe('overlaps', () => {
  it('uses closed ranges on the same file only', () => {
    // touching at line 12 shares a line -> match
    expect(overlaps(f('a.ts', 10, 12), f('a.ts', 12, 20))).toBe(true);
    // [10,11] and [12,20] share no line
    expect(overlaps(f('a.ts', 10, 11), f('a.ts', 12, 20))).toBe(false);
    // identical lines, different file
    expect(overlaps(f('a.ts', 10, 12), f('b.ts', 10, 12))).toBe(false);
  });
});

describe('scoreCase', () => {
  it('passes, then fails when a must_not_flag hit lowers precision (AC-26)', () => {
    const exps = [exp('must_find', 'a.ts', 10, 12), exp('must_not_flag', 'a.ts', 40, 42)];
    const ok = scoreCase(exps, [f('a.ts', 11, 11)], []);
    // all must_find matched, nothing violated
    expect(ok.outcome).toBe('passed');
    expect(aggregateRun([{ score: ok, errored: false }]).metrics.precision).toBe(1);

    const bad = scoreCase(exps, [f('a.ts', 11, 11), f('a.ts', 41, 41)], []);
    // a finding hit the must_not_flag range: case fails, precision 1/2
    expect(bad.outcome).toBe('failed');
    expect(bad.violated).toHaveLength(1);
    expect(aggregateRun([{ score: bad, errored: false }]).metrics.precision).toBe(0.5);
  });

  it('counts duplicate findings in precision, recall once per expectation, unlabeled apart (AC-27)', () => {
    const s = scoreCase(
      [exp('must_find', 'a.ts', 10, 12)],
      [f('a.ts', 10, 10), f('a.ts', 11, 11), f('z.ts', 1, 1)],
      [],
    );
    // two findings on the same expectation: both are true positives, one expectation matched
    expect(s.tp_findings).toBe(2);
    expect(s.matched).toHaveLength(1);
    // the finding in z.ts matches nothing
    expect(s.unlabeled).toBe(1);
    const m = aggregateRun([{ score: s, errored: false }]).metrics;
    // unlabeled excluded from precision: 2 / (2 + 0)
    expect(m.precision).toBe(1);
    expect(m.unlabeled).toBe(1);
  });

  it('does not match on a dropped finding but counts it as an invalid citation (AC-28)', () => {
    const s = scoreCase([exp('must_find', 'a.ts', 10, 12)], [], [{ finding: f('a.ts', 10, 12) }]);
    // dropped findings never match
    expect(s.matched).toHaveLength(0);
    expect(s.outcome).toBe('failed');
    const m = aggregateRun([{ score: s, errored: false }]).metrics;
    expect(m.invalid_citations).toBe(1);
    // 0 grounded of 1 total
    expect(m.grounding_pass_rate).toBe(0);
  });

  it('is deterministic and fast on 50 cases x 50 findings (AC-30)', () => {
    const exps = [exp('must_find', 'a.ts', 10, 12), exp('must_not_flag', 'a.ts', 100, 110)];
    const findings = Array.from({ length: 50 }, (_, i) => f('a.ts', i * 3, i * 3 + 1));
    const run = () =>
      aggregateRun(
        Array.from({ length: 50 }, () => ({
          score: scoreCase(exps, findings, []),
          errored: false,
          cost_usd: 0.01,
        })),
      );
    const t0 = performance.now();
    const first = run();
    const elapsed = performance.now() - t0;
    // identical input scored twice gives deep-equal output
    expect(run()).toEqual(first);
    // generous bound against the 100 ms budget
    expect(elapsed).toBeLessThan(100);
  });
});

describe('aggregateRun', () => {
  it('reports undefined metrics on zero denominators and excludes errored cases (AC-29)', () => {
    const empty = aggregateRun([{ score: null, errored: true }]);
    // no scored cases: every ratio is not applicable, errored counted separately
    expect(empty.metrics.recall).toBeUndefined();
    expect(empty.metrics.precision).toBeUndefined();
    expect(empty.metrics.grounding_pass_rate).toBeUndefined();
    expect(empty.metrics.cases_errored).toBe(1);
    expect(empty.metrics.cases_scored).toBe(0);

    const only = scoreCase([exp('must_not_flag', 'a.ts', 1, 2)], [], []);
    const m = aggregateRun([
      { score: only, errored: false },
      { score: null, errored: true },
    ]).metrics;
    // no must_find, no findings: recall/precision/grounding all undefined, case passes
    expect(m.recall).toBeUndefined();
    expect(m.precision).toBeUndefined();
    expect(m.grounding_pass_rate).toBeUndefined();
    expect(m.cases_passed).toBe(1);
    expect(m.cases_scored).toBe(1);
  });

  it('sums cost and returns null when a scored case cost is unknown', () => {
    const s = scoreCase([exp('must_find', 'a.ts', 1, 2)], [f('a.ts', 1, 1)], []);
    // all known: summed
    expect(
      aggregateRun([
        { score: s, errored: false, cost_usd: 0.25 },
        { score: s, errored: false, cost_usd: 0.5 },
      ]).cost_usd,
    ).toBe(0.75);
    // one unknown: whole run unknown
    expect(
      aggregateRun([
        { score: s, errored: false, cost_usd: 0.25 },
        { score: s, errored: false, cost_usd: null },
      ]).cost_usd,
    ).toBeNull();
  });
});

describe('purity (AC-24)', () => {
  it('has no LLMProvider or runtime imports', () => {
    const src = readFileSync(new URL('./scoring.ts', import.meta.url), 'utf8');
    // scoring must stay model-free
    expect(src).not.toMatch(/LLMProvider/);
    // only a type import from the shared contracts
    expect(src.match(/^import .*$/gm)).toEqual([
      "import type { AgentEvalMetrics, EvalCaseOutcome, EvalExpectation } from '@devdigest/shared';",
    ]);
  });
});
