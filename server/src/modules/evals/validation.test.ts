// Covers: validateCase — AC-10 rules (name, diff, expectations, file-in-diff, line range, overlap, size).
import { describe, it, expect } from 'vitest';
import type { EvalExpectation } from '@devdigest/shared';
import { validateCase } from './validation.js';
import { EVAL_MAX_DIFF_BYTES } from './constants.js';

const DIFF = 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1,1 +1,2 @@\n x\n+y\n';
const exp = (o: Partial<EvalExpectation> = {}): EvalExpectation => ({
  kind: 'must_find',
  file: 'a.ts',
  start_line: 1,
  end_line: 2,
  ...o,
});
const base = () => ({ name: 'n', input_diff: DIFF, expectations: [exp()] });
const paths = (i: Parameters<typeof validateCase>[0]) => validateCase(i).map((e) => e.path);

describe('validateCase', () => {
  it('accepts a valid case', () => {
    // Expected: no errors.
    expect(validateCase(base())).toEqual([]);
  });

  it('reports each rule at the right path', () => {
    // Expected: empty name -> name.
    expect(paths({ ...base(), name: '  ' })).toEqual(['name']);
    // Expected: empty diff -> input_diff only.
    expect(paths({ ...base(), input_diff: '' })).toEqual(['input_diff']);
    // Expected: zero expectations -> expectations.
    expect(paths({ ...base(), expectations: [] })).toEqual(['expectations']);
    // Expected: file missing from diff -> expectations.0.file.
    expect(paths({ ...base(), expectations: [exp({ file: 'z.ts' })] })).toEqual(['expectations.0.file']);
    // Expected: start > end -> end_line.
    expect(paths({ ...base(), expectations: [exp({ start_line: 3, end_line: 2 })] })).toEqual([
      'expectations.0.end_line',
    ]);
    // Expected: line 0 -> start_line.
    expect(paths({ ...base(), expectations: [exp({ start_line: 0, end_line: 1 })] })).toEqual([
      'expectations.0.start_line',
    ]);
  });

  it('flags cross-kind overlap but not same-kind or disjoint ranges', () => {
    // Expected: overlapping must_find / must_not_flag -> error on the later one.
    expect(
      paths({ ...base(), expectations: [exp(), exp({ kind: 'must_not_flag', start_line: 2, end_line: 5 })] }),
    ).toEqual(['expectations.1']);
    // Expected: disjoint cross-kind and overlapping same-kind are fine.
    expect(
      paths({
        ...base(),
        expectations: [exp(), exp({ kind: 'must_not_flag', start_line: 5, end_line: 6 }), exp({ start_line: 2 })],
      }),
    ).toEqual([]);
  });

  it('enforces the byte and count limits', () => {
    // Expected: multibyte diff over 1 MB by bytes (not chars) is rejected.
    const big = DIFF + 'é'.repeat(EVAL_MAX_DIFF_BYTES / 2);
    expect(big.length).toBeLessThan(EVAL_MAX_DIFF_BYTES + DIFF.length);
    expect(paths({ ...base(), input_diff: big })).toEqual(['input_diff']);
    // Expected: 51 expectations rejected.
    expect(paths({ ...base(), expectations: Array.from({ length: 51 }, () => exp()) })).toEqual(['expectations']);
  });
});
