// Covers: runner + scoring — metrics react predictably to prompt changes with a stub model (AC-43, model-free)
import { describe, expect, it } from 'vitest';
import type { EvalExpectation } from '@devdigest/shared';
import { EvalRunner, type EvalRunSnapshot } from './runner.js';
import { InMemoryEvalRunStore, StubLLMProvider, addedFileDiff, stubFinding } from './test-stubs.js';

const exp = (kind: EvalExpectation['kind'], file: string, s: number, e: number): EvalExpectation => ({
  kind,
  file,
  start_line: s,
  end_line: e,
});

const lines = ['l1', 'l2', 'l3', 'l4'];
const snapshot = (systemPrompt: string): EvalRunSnapshot => ({
  runId: 'r',
  provider: 'openai',
  model: 'm',
  systemPrompt,
  strategy: 'single-pass',
  skills: [],
  cases: [
    {
      id: 'c1',
      name: 'bug',
      input_diff: addedFileDiff('a.ts', lines),
      expectations: [exp('must_find', 'a.ts', 1, 1), exp('must_find', 'a.ts', 3, 3)],
    },
    {
      id: 'c2',
      name: 'clean',
      input_diff: addedFileDiff('b.ts', lines),
      expectations: [exp('must_not_flag', 'b.ts', 4, 4), exp('must_find', 'b.ts', 2, 2)],
    },
  ],
});

async function run(systemPrompt: string) {
  const store = new InMemoryEvalRunStore(snapshot(systemPrompt));
  const llm = new StubLLMProvider({
    rules: [
      { marker: 'THOROUGH', findings: [stubFinding('a.ts', 1, 1), stubFinding('a.ts', 3, 3), stubFinding('b.ts', 2, 2)] },
      { marker: 'LAZY', findings: [stubFinding('a.ts', 1, 1)] },
      { marker: 'NOISY', findings: [stubFinding('a.ts', 1, 1), stubFinding('b.ts', 4, 4), stubFinding('a.ts', 99, 99)] },
    ],
  });
  await new EvalRunner(store, async () => llm).execute('r');
  return store.final!.metrics!;
}

describe('eval metric sensitivity (no model)', () => {
  it('recall rises with a thorough prompt, precision falls with a noisy one, grounding drops invalid citations', async () => {
    const thorough = await run('THOROUGH');
    const lazy = await run('LAZY');
    const noisy = await run('NOISY');

    // expected: thorough finds all 3 must_find, lazy only 1 of 3
    expect(thorough.recall).toBe(1);
    expect(lazy.recall).toBeCloseTo(1 / 3);
    expect(thorough.recall!).toBeGreaterThan(lazy.recall!);
    // expected: thorough has no false positives; noisy flags a must_not_flag line
    expect(thorough.precision).toBe(1);
    expect(noisy.precision!).toBeLessThan(thorough.precision!);
    // expected: the stub returns the same findings for both cases, so cross-file
    // citations are dropped by grounding; noisy adds a.ts:99 on top (3 vs 4)
    expect(noisy.invalid_citations).toBeGreaterThan(thorough.invalid_citations);
  });
});
