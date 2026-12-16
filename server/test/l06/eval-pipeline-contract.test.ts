// Covers: eval-pipeline contract validation (expectation refine, strict case input, expectation cap)
import { describe, it, expect } from 'vitest';
import { EvalExpectation, AgentEvalCaseInput, EVAL_MAX_EXPECTATIONS } from '../../src/vendor/shared/contracts/eval-pipeline.js';

const exp = { kind: 'must_find', file: 'a.ts', start_line: 1, end_line: 2 } as const;
const input = { name: 'n', input_diff: 'diff', expectations: [exp] };

describe('eval-pipeline contracts', () => {
  it('rejects bad expectation ranges', () => {
    // start after end is invalid
    expect(EvalExpectation.safeParse({ ...exp, start_line: 5, end_line: 2 }).success).toBe(false);
    // line 0 is invalid
    expect(EvalExpectation.safeParse({ ...exp, start_line: 0 }).success).toBe(false);
    // a valid closed range passes
    expect(EvalExpectation.safeParse(exp).success).toBe(true);
  });

  it('rejects server-assigned keys and oversized expectation lists', () => {
    // unknown keys are rejected (no mass assignment)
    expect(AgentEvalCaseInput.safeParse({ ...input, id: 'x' }).success).toBe(false);
    expect(AgentEvalCaseInput.safeParse({ ...input, dataset_version: 3 }).success).toBe(false);
    // exactly the max is accepted, one over is rejected
    const many = (n: number) => Array.from({ length: n }, () => exp);
    expect(AgentEvalCaseInput.safeParse({ ...input, expectations: many(EVAL_MAX_EXPECTATIONS) }).success).toBe(true);
    expect(AgentEvalCaseInput.safeParse({ ...input, expectations: many(EVAL_MAX_EXPECTATIONS + 1) }).success).toBe(false);
  });
});
