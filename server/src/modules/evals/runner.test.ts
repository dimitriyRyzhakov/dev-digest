// Covers: runner.ts — frozen snapshot (AC-15), per-case errors (AC-20), failed runs (AC-21), model-free scoring (AC-24), no product writes (AC-23)
import { describe, expect, it } from 'vitest';
import type { EvalExpectation } from '@devdigest/shared';
import { EvalRunner, type EvalRunSnapshot, type EvalSnapshotCase } from './runner.js';
import { scoreCase } from './scoring.js';
import {
  InMemoryEvalRunStore,
  StubLLMProvider,
  addedFileDiff,
  stubFinding,
} from './test-stubs.js';

const mustFind = (file: string, s: number, e: number): EvalExpectation => ({
  kind: 'must_find',
  file,
  start_line: s,
  end_line: e,
});

const mkCase = (id: string, file: string): EvalSnapshotCase => ({
  id,
  name: `case-${id}`,
  input_diff: addedFileDiff(file, ['const a = 1;', 'const b = 2;', `// ${id}`]),
  expectations: [mustFind(file, 1, 2)],
});

const mkSnapshot = (cases: EvalSnapshotCase[]): EvalRunSnapshot => ({
  runId: 'run-1',
  provider: 'openai',
  model: 'm',
  systemPrompt: 'BASE',
  strategy: 'single-pass',
  skills: [],
  cases,
});

const rules = (file: string) => [{ marker: 'BASE', findings: [stubFinding(file, 1, 2)] }];

describe('EvalRunner', () => {
  it('scores each case against the frozen snapshot, ignoring later edits to live state (AC-15, AC-23)', async () => {
    const cases = [mkCase('c1', 'a.ts'), mkCase('c2', 'b.ts')];
    const snap = mkSnapshot(cases);
    const llmRules = [
      { marker: 'BASE', findings: [stubFinding('a.ts', 1, 2), stubFinding('b.ts', 1, 2)] },
    ];

    const control = new InMemoryEvalRunStore(snap);
    await new EvalRunner(control, async () => new StubLLMProvider({ rules: llmRules })).execute('run-1');

    const store = new InMemoryEvalRunStore(snap);
    const llm = new StubLLMProvider({
      rules: llmRules,
      onCall: () => {
        // live agent + cases edited mid-run
        store.live.systemPrompt = 'CHANGED';
        store.live.cases = [];
      },
    });
    await new EvalRunner(store, async () => llm).execute('run-1');

    // expected: identical results despite the mid-run edits
    expect(store.results).toEqual(control.results.map((r) => ({ ...r, duration_ms: expect.any(Number) })));
    // expected: snapshot is read exactly once and only the 5 store methods are used
    expect(store.calls.filter((c) => c === 'loadSnapshot')).toHaveLength(1);
    expect(new Set(store.calls)).toEqual(
      new Set(['loadSnapshot', 'setStatus', 'recordCaseResult', 'bumpProgress', 'finalize']),
    );
    expect(store.progress).toEqual([
      { done: 1, total: 2 },
      { done: 2, total: 2 },
    ]);
    expect(store.final?.status).toBe('completed');
  });

  it('marks a failing case errored, scores the rest and excludes it from denominators (AC-20)', async () => {
    const bad = mkCase('bad', 'a.ts');
    bad.input_diff += '\n+BOOM';
    const store = new InMemoryEvalRunStore(mkSnapshot([bad, mkCase('ok', 'b.ts')]));
    const llm = new StubLLMProvider({ rules: rules('b.ts'), failWhenContains: ['BOOM'] });
    await new EvalRunner(store, async () => llm).execute('run-1');

    // expected: errored case has an error, the other passes
    expect(store.results.map((r) => r.outcome)).toEqual(['errored', 'passed']);
    expect(store.results[0]?.error).toContain('stub LLM failure');
    expect(store.final?.status).toBe('completed_with_errors');
    // expected: recall over the one scored case only
    expect(store.final?.metrics).toMatchObject({ recall: 1, cases_scored: 1, cases_errored: 1 });
  });

  it('fails the run with a reason and no metrics when all cases error or the LLM cannot be resolved (AC-21)', async () => {
    const allBad = new InMemoryEvalRunStore(mkSnapshot([mkCase('c1', 'a.ts')]));
    await new EvalRunner(allBad, async () => new StubLLMProvider({ failWhenContains: ['Review'] })).execute('run-1');
    // expected: failed, reason set, no metrics
    expect(allBad.final?.status).toBe('failed');
    expect(allBad.final?.failure_reason).toBeTruthy();
    expect(allBad.final?.metrics).toBeUndefined();

    const noLlm = new InMemoryEvalRunStore(mkSnapshot([mkCase('c1', 'a.ts')]));
    await new EvalRunner(noLlm, async () => {
      throw new Error('no API key');
    }).execute('run-1');
    // expected: failed before running anything
    expect(noLlm.final?.status).toBe('failed');
    expect(noLlm.final?.failure_reason).toContain('no API key');
    expect(noLlm.statuses).toEqual([]);
    expect(noLlm.results).toEqual([]);
  });

  it('scoring never touches the model (AC-24)', async () => {
    const store = new InMemoryEvalRunStore(mkSnapshot([mkCase('c1', 'a.ts')]));
    const llm = new StubLLMProvider({ rules: rules('a.ts') });
    const score: typeof scoreCase = (...args) => {
      llm.armed = true; // any model call from here on throws
      try {
        return scoreCase(...args);
      } finally {
        llm.armed = false;
      }
    };
    await new EvalRunner(store, async () => llm, { score }).execute('run-1');
    // expected: scoring completed without throwing
    expect(store.results[0]?.outcome).toBe('passed');
    expect(store.final?.status).toBe('completed');
  });
});
