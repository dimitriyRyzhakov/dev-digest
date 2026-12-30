import type { UnifiedDiff, DiffHunk } from '@devdigest/shared';

/**
 * Repo-relative path prefixes whose diff sections are dropped BEFORE review.
 * These are DevDigest's own exported artifacts, not the target repo's code:
 *
 *  - `.devdigest/` — the checked-in agent config AND the ncc runner bundle
 *    (`.devdigest/runner/index.mjs`), a single minified megafile. GitHub rejects
 *    an inline comment on such a file with 422 "diff too large" and — because a
 *    review is all-or-nothing — fails the ENTIRE review. This prefix is the fix
 *    for that 422; it only ever appears in the diff of the export/update PR
 *    itself, but that PR would otherwise never post a passing review.
 *  - `.github/workflows/` — the generated GHA workflow; reviewing our own
 *    generated CI YAML is pure noise.
 *
 * Stripping them from the RAW diff (not just the parsed file list) matters:
 * single-pass review feeds `diff.raw` straight to the model
 * (`reviewer-core/review/run.ts`), so filtering only `files` would still spend
 * tokens on — and let the model cite — the ignored paths.
 */
export const IGNORED_DIFF_PREFIXES = ['.devdigest/', '.github/workflows/'] as const;

function isIgnoredDiffPath(path: string): boolean {
  return IGNORED_DIFF_PREFIXES.some((prefix) => path.startsWith(prefix));
}

/**
 * True only when BOTH sides of a `diff --git` section are surely ignored paths.
 * The PR author chooses file names, so anything unclear (renames without
 * hunks, git-quoted paths, odd headers) counts as not ignored: reviewing too
 * much is safe, dropping a file is not.
 */
function isIgnoredSection(section: string[]): boolean {
  const hunkAt = section.findIndex((line) => line.startsWith('@@ '));
  const header = hunkAt === -1 ? section : section.slice(0, hunkAt);

  // Text changes name each side on a line of its own.
  const oldSide = header.find((line) => line.startsWith('--- '))?.slice(4);
  const newSide = header.find((line) => line.startsWith('+++ '))?.slice(4);
  if (oldSide !== undefined && newSide !== undefined) {
    const ignoredSide = (side: string, prefix: string) =>
      side === '/dev/null' || (side.startsWith(prefix) && isIgnoredDiffPath(side.slice(prefix.length)));
    return ignoredSide(oldSide, 'a/') && ignoredSide(newSide, 'b/');
  }

  // Binary, empty and mode-only changes have just `diff --git a/<path> b/<path>`.
  // Without a rename or copy both paths are equal, so the line splits in half.
  if (header.some((line) => line.startsWith('rename ') || line.startsWith('copy '))) return false;
  const paths = (section[0] ?? '').slice('diff --git '.length);
  const path = paths.slice('a/'.length, (paths.length - 1) / 2);
  return paths === `a/${path} b/${path}` && isIgnoredDiffPath(path);
}

/**
 * Remove whole `diff --git` sections for ignored paths from a raw unified diff,
 * keeping the raw text and the later-parsed file list consistent. Content lines
 * always start with ` `, `+`, `-` or `\`, so only a real header starts a section.
 */
export function stripIgnoredFiles(raw: string): string {
  const sections: string[][] = [[]];
  for (const line of raw.split('\n')) {
    if (line.startsWith('diff --git ')) sections.push([]);
    sections[sections.length - 1]!.push(line);
  }
  return sections
    .filter((section) => section.length > 0 && !isIgnoredSection(section))
    .map((section) => section.join('\n'))
    .join('\n');
}

/**
 * Minimal unified-diff parser — a self-contained agent-runner copy of the
 * server's `git/diff-parser.ts` (not importable here: it lives outside this
 * package's owned paths and the bundle must stay self-contained, importing
 * nothing from `node_modules/@devdigest/*` or sibling packages at runtime).
 * Produces the exact `UnifiedDiff` shape the citation-grounding gate
 * (`groundFindings`, reviewer-core) needs: per-file hunks + the set of
 * new-side line numbers each hunk covers.
 *
 * Handles standard unified diff output as returned by GitHub's
 * `Accept: application/vnd.github.v3.diff` PR endpoint:
 *   diff --git a/path b/path
 *   --- a/path
 *   +++ b/path
 *   @@ -oldStart,oldLines +newStart,newLines @@
 */
export function parseUnifiedDiff(raw: string): UnifiedDiff {
  const files: UnifiedDiff['files'] = [];
  const lines = raw.split('\n');
  // A diff string that ends with a trailing newline (the overwhelmingly common
  // case — `git diff`/GitHub's diff endpoint always terminate the last line)
  // produces one extra empty element from `split('\n')`. Without dropping it,
  // that phantom "line" gets counted as a context line, over-extending the
  // last hunk's new-side line coverage by one — which would make the
  // citation-grounding gate too lenient (accepting a finding one line past
  // the real hunk).
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();

  let current: UnifiedDiff['files'][number] | null = null;
  let hunk: DiffHunk | null = null;
  let newLineCursor = 0;
  // Lines the current hunk still owes per its `@@` header. Until both run out,
  // `+++ x` is an added `++ x` and `--- x` a deleted `-- x`, not a file header.
  let oldLeft = 0;
  let newLeft = 0;

  const flushHunk = () => {
    if (current && hunk) current.hunks.push(hunk);
    hunk = null;
  };
  const flushFile = () => {
    flushHunk();
    if (current) files.push(current);
    current = null;
  };

  for (const line of lines) {
    if (line.startsWith('diff --git')) {
      flushFile();
      current = { path: '', additions: 0, deletions: 0, hunks: [] };
      oldLeft = newLeft = 0;
      continue;
    }
    const inHunk = oldLeft > 0 || newLeft > 0;
    if (!inHunk && line.startsWith('+++ ')) {
      if (!current) current = { path: '', additions: 0, deletions: 0, hunks: [] };
      const p = line.slice(4).replace(/^b\//, '').trim();
      current.path = p === '/dev/null' ? current.path : p;
      continue;
    }
    if (!inHunk && line.startsWith('--- ')) continue;
    // Safe even inside a hunk: content always has a ` `, `+`, `-` or `\` prefix.
    const hh = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
    if (hh) {
      flushHunk();
      const newStart = Number(hh[3]);
      const newLines = hh[4] ? Number(hh[4]) : 1;
      hunk = {
        file: current?.path ?? '',
        oldStart: Number(hh[1]),
        oldLines: hh[2] ? Number(hh[2]) : 1,
        newStart,
        newLines,
        newLineNumbers: [],
      };
      newLineCursor = newStart;
      oldLeft = hunk.oldLines;
      newLeft = newLines;
      continue;
    }
    if (!current || !hunk) continue;
    if (line.startsWith('\\')) continue; // "\ No newline at end of file"
    if (line.startsWith('+')) {
      current.additions++;
      hunk.newLineNumbers.push(newLineCursor);
      newLineCursor++;
      newLeft--;
    } else if (line.startsWith('-')) {
      current.deletions++;
      oldLeft--;
      // deletion: no new-side line consumed
    } else {
      // context line: advances new-side cursor and counts as covered
      hunk.newLineNumbers.push(newLineCursor);
      newLineCursor++;
      oldLeft--;
      newLeft--;
    }
  }
  flushFile();

  return { raw, files: files.filter((f) => f.path) };
}
