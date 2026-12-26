import { describe, expect, it } from 'vitest';
import { parseUnifiedDiff as parse } from '../src/adapters/git/diff-parser.js';

/** This parser counts the empty string after a final newline as a context line, so drop it here. */
const parseUnifiedDiff = (raw: string) => parse(raw.trimEnd());

/** The PR author controls these lines; the same cases run in agent-runner/src/diff.test.ts. */
describe('parseUnifiedDiff with content that looks like a header', () => {
  const file = (hunk: string, path = 'src/a.ts') =>
    `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n${hunk}`;

  it('an added "++ b/other.ts" line does not rename the file', () => {
    const [f, ...rest] = parseUnifiedDiff(file('@@ -1 +1,3 @@\n x\n+++ b/other.ts\n+evil()\n')).files;
    expect(rest).toEqual([]);
    expect(f).toMatchObject({ path: 'src/a.ts', additions: 2 });
    expect(f!.hunks[0]!.newLineNumbers).toEqual([1, 2, 3]);
  });

  it('a deleted "-- x" line counts as a deletion and shifts nothing', () => {
    const [f] = parseUnifiedDiff(file('@@ -1,3 +1,2 @@\n x\n--- old comment\n-b\n+c\n')).files;
    expect(f).toMatchObject({ additions: 1, deletions: 2 });
    expect(f!.hunks[0]!.newLineNumbers).toEqual([1, 2]);
  });

  it('"No newline at end of file" shifts nothing', () => {
    const [f] = parseUnifiedDiff(
      file('@@ -1 +1,2 @@\n-a\n\\ No newline at end of file\n+b\n+c\n\\ No newline at end of file\n'),
    ).files;
    expect(f!.hunks[0]!.newLineNumbers).toEqual([1, 2]);
  });

  it('a truncated hunk does not swallow the next file', () => {
    const { files } = parseUnifiedDiff(file('@@ -1,9 +1,9 @@\n+a\n') + file('@@ -1 +1 @@\n-x\n+y\n', 'src/b.ts'));
    expect(files.map((f) => [f.path, f.additions])).toEqual([['src/a.ts', 1], ['src/b.ts', 1]]);
  });
});
