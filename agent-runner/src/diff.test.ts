import { describe, it, expect } from 'vitest';
import { parseUnifiedDiff, stripIgnoredFiles } from './diff.js';

/**
 * Sanity test for the self-authored unified-diff parser (agent-runner cannot
 * import the server's `git/diff-parser.ts` — outside owned paths and would
 * break the ncc bundle's self-containment). Must produce the exact
 * `UnifiedDiff`/`DiffHunk` shape the citation-grounding gate needs: per-file
 * hunks with the set of new-side line numbers they cover.
 */
export const FIXTURE_DIFF_RAW = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -9,3 +9,4 @@
 host: 'localhost',
+apiKey: 'sk_live_abcdef123456',
 port: 3000,
 timeout: 30,
`;

describe('parseUnifiedDiff', () => {
  it('parses a single-file, single-hunk diff into files + hunks + new-side line numbers', () => {
    const diff = parseUnifiedDiff(FIXTURE_DIFF_RAW);

    expect(diff.raw).toBe(FIXTURE_DIFF_RAW);
    expect(diff.files).toHaveLength(1);
    const file = diff.files[0]!;
    expect(file.path).toBe('src/config.ts');
    expect(file.additions).toBe(1);
    expect(file.deletions).toBe(0);
    expect(file.hunks).toHaveLength(1);

    const hunk = file.hunks[0]!;
    expect(hunk.oldStart).toBe(9);
    expect(hunk.oldLines).toBe(3);
    expect(hunk.newStart).toBe(9);
    expect(hunk.newLines).toBe(4);
    // context(9), added(10), context(11), context(12)
    expect(hunk.newLineNumbers).toEqual([9, 10, 11, 12]);
  });

  it('a line NOT covered by any hunk (e.g. 999) is absent from new-side line numbers', () => {
    const diff = parseUnifiedDiff(FIXTURE_DIFF_RAW);
    const covered = new Set(diff.files[0]!.hunks.flatMap((h) => h.newLineNumbers));
    expect(covered.has(999)).toBe(false);
  });

  it('handles multiple files', () => {
    const raw = `diff --git a/a.ts b/a.ts
--- a/a.ts
+++ b/a.ts
@@ -1,1 +1,2 @@
 line one
+line two
diff --git a/b.ts b/b.ts
--- a/b.ts
+++ b/b.ts
@@ -5,2 +5,2 @@
-old line
+new line
 unchanged
`;
    const diff = parseUnifiedDiff(raw);
    expect(diff.files.map((f) => f.path)).toEqual(['a.ts', 'b.ts']);
    expect(diff.files[1]!.deletions).toBe(1);
    expect(diff.files[1]!.additions).toBe(1);
  });
});

describe('stripIgnoredFiles', () => {
  const raw = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -1,1 +1,2 @@
 keep me
+real change
diff --git a/.devdigest/runner/index.js b/.devdigest/runner/index.js
--- a/.devdigest/runner/index.js
+++ b/.devdigest/runner/index.js
@@ -1,1 +1,1 @@
-old bundle
+new bundle
diff --git a/.github/workflows/devdigest-review.yml b/.github/workflows/devdigest-review.yml
--- a/.github/workflows/devdigest-review.yml
+++ b/.github/workflows/devdigest-review.yml
@@ -1,1 +1,2 @@
 name: DevDigest Review
+on: pull_request
`;

  it('drops the .devdigest/ runner bundle (the source of the GitHub 422)', () => {
    const files = parseUnifiedDiff(stripIgnoredFiles(raw)).files.map((f) => f.path);
    expect(files).not.toContain('.devdigest/runner/index.js');
  });

  it('drops the generated .github/workflows/ file', () => {
    const files = parseUnifiedDiff(stripIgnoredFiles(raw)).files.map((f) => f.path);
    expect(files).not.toContain('.github/workflows/devdigest-review.yml');
  });

  it('keeps the target repo files untouched', () => {
    const diff = parseUnifiedDiff(stripIgnoredFiles(raw));
    expect(diff.files.map((f) => f.path)).toEqual(['src/config.ts']);
    expect(diff.files[0]!.additions).toBe(1);
    // the kept section's content survives verbatim
    expect(diff.raw).toContain('+real change');
    expect(diff.raw).not.toContain('new bundle');
  });

  it('is a no-op when nothing is ignored', () => {
    expect(stripIgnoredFiles(FIXTURE_DIFF_RAW)).toBe(FIXTURE_DIFF_RAW);
  });
});

describe('stripIgnoredFiles with names chosen by the PR author', () => {
  const text = (from: string, to: string, header = `diff --git ${from} ${to}`) =>
    `${header}\n--- ${from}\n+++ ${to}\n@@ -1 +1 @@\n-a\n+b\n`;

  it.each([
    ['a path containing " b/.devdigest/"', text('a/src b/.devdigest/x.js', 'b/src b/.devdigest/x.js')],
    ['a rename out of an ignored folder', text('a/.devdigest/x.js', 'b/src/x.js')],
    ['a rename into an ignored folder', text('a/src/x.js', 'b/.devdigest/x.js')],
    [
      'a pure rename into an ignored folder',
      'diff --git a/src/x.js b/.devdigest/x.js\nsimilarity index 100%\nrename from src/x.js\nrename to .devdigest/x.js\n',
    ],
    ['a binary file', 'diff --git a/src/x.png b/src/x.png\nBinary files a/src/x.png and b/src/x.png differ\n'],
  ])('keeps %s', (_name, raw) => {
    expect(stripIgnoredFiles(raw)).toBe(raw);
  });

  it.each([
    ['a change', text('a/.devdigest/x.js', 'b/.devdigest/x.js')],
    ['an added file', text('/dev/null', 'b/.devdigest/x.js', 'diff --git a/.devdigest/x.js b/.devdigest/x.js')],
    ['a deleted file', text('a/.devdigest/x.js', '/dev/null', 'diff --git a/.devdigest/x.js b/.devdigest/x.js')],
    ['an empty file', 'diff --git a/.devdigest/memory.jsonl b/.devdigest/memory.jsonl\nnew file mode 100644\n'],
  ])('drops %s in an ignored folder and keeps its neighbour', (_name, raw) => {
    const kept = text('a/src/y.js', 'b/src/y.js');
    expect(stripIgnoredFiles(raw + kept)).toBe(kept);
  });
});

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
