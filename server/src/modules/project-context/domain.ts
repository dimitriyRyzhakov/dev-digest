import type {
  DocCategory,
  ProjectContextEntry,
  ProjectContextSourceKind,
  ProjectDocUnreadable,
} from '@devdigest/shared';
import {
  MAX_BLOCK_TOKENS,
  MAX_DIFF_SCAN_CHARS,
  MAX_DOC_TOKENS,
  MAX_HEADER_LINE_CHARS,
  TRUNCATION_MARKER,
} from './constants.js';

/**
 * M5 project context — pure rules: doc category, byte order, per-doc
 * truncation, the ordered / deduped / budgeted send plan, and the attached doc
 * paths a PR diff touches. No I/O: the tokenizer and the engine's block
 * renderer come in as parameters.
 */

/** Counts tokens of a string (the run trace tokenizer). */
export type CountTokens = (text: string) => number;
/** Renders one doc's block for a given body text (heading + wrapped body). */
export type RenderDoc = (text: string) => string;

// ---------------------------------------------------------------- categories

/**
 * AC-3 — first matching rule wins: a directory segment `specs` → specs; `docs`
 * → docs; `insights` or the file name `INSIGHTS.md` → insights; else other.
 * Segment names compare case-insensitively.
 */
export function categoryOf(path: string): DocCategory {
  const segments = path.split('/');
  const file = segments.pop() ?? '';
  const dirs = new Set(segments.map((s) => s.toLowerCase()));
  if (dirs.has('specs')) return 'specs';
  if (dirs.has('docs')) return 'docs';
  if (dirs.has('insights') || file.toLowerCase() === 'insights.md') return 'insights';
  return 'other';
}

// ---------------------------------------------------------------- byte order

const encoder = new TextEncoder();

function compareBytes(a: Uint8Array, b: Uint8Array): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    if (a[i] !== b[i]) return a[i]! - b[i]!;
  }
  return a.length - b.length;
}

/** AC-2 / AC-4 — sort paths by their UTF-8 bytes (git's order), not UTF-16 units. */
export function sortPathsBytewise(paths: readonly string[]): string[] {
  return paths
    .map((p) => ({ p, b: encoder.encode(p) }))
    .sort((x, y) => compareBytes(x.b, y.b))
    .map((x) => x.p);
}

// ---------------------------------------------------------------- truncation

export interface TruncatedDoc {
  /** Body text to render (cut + marker line when truncated). */
  text: string;
  /** Tokens of the rendered block for `text`. */
  tokens: number;
  truncated: boolean;
}

/** Never end a cut between the two halves of a surrogate pair. */
function safeCut(text: string, n: number): string {
  if (n > 0 && n < text.length) {
    const c = text.charCodeAt(n - 1);
    if (c >= 0xd800 && c <= 0xdbff) return text.slice(0, n - 1);
  }
  return text.slice(0, n);
}

function withMarker(prefix: string): string {
  return `${prefix}${prefix.endsWith('\n') || prefix.length === 0 ? '' : '\n'}${TRUNCATION_MARKER}`;
}

/**
 * AC-19 / AC-7 — the doc's text as it is sent: whole when its rendered block is
 * ≤ `maxTokens`, else the longest prefix whose block (with the marker line)
 * fits, ended by the marker. Tokens are counted on the rendered block.
 */
export function truncateDoc(
  text: string,
  count: CountTokens,
  render: RenderDoc,
  maxTokens: number = MAX_DOC_TOKENS,
): TruncatedDoc {
  const full = count(render(text));
  if (full <= maxTokens) return { text, tokens: full, truncated: false };
  // Binary search on the prefix length: largest n with block(n) ≤ maxTokens.
  let lo = 0;
  let hi = text.length;
  let best = withMarker('');
  let bestTokens = count(render(best));
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const candidate = withMarker(safeCut(text, mid));
    const tokens = count(render(candidate));
    if (tokens <= maxTokens) {
      best = candidate;
      bestTokens = tokens;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return { text: best, tokens: bestTokens, truncated: true };
}

// ---------------------------------------------------------------- send plan

/** One ordered source of attached paths: the agent, then each sent skill. */
export interface DocSource {
  kind: ProjectContextSourceKind;
  name: string;
  paths: readonly string[];
}

/** What is known about one doc's text: readable (tokens of its block) or why not. */
export type DocInfo =
  | { kind: 'ok'; tokens: number; truncated: boolean }
  | { kind: ProjectDocUnreadable };

export interface ProjectContextPlan {
  /** One entry per distinct path, in send order (sent and skipped). */
  entries: ProjectContextEntry[];
  /** Paths actually sent, in order. */
  sent: string[];
  /** Sum of the sent docs' tokens (a duplicate counts once). */
  totalTokens: number;
}

/**
 * AC-14 / AC-15 / AC-20 / AC-21 — walk the sources in order (agent first, then
 * each sent skill), keep each path once at its first position with that
 * source, skip unreadable docs with their reason, and skip a doc whose tokens
 * would take the block over `maxBlockTokens` (reason `budget`) — later, smaller
 * docs are still tried. A path with no info is `not_found`.
 */
export function planProjectContext(
  sources: readonly DocSource[],
  info: ReadonlyMap<string, DocInfo>,
  commitSha: string | null,
  maxBlockTokens: number = MAX_BLOCK_TOKENS,
): ProjectContextPlan {
  const seen = new Set<string>();
  const entries: ProjectContextEntry[] = [];
  const sent: string[] = [];
  let totalTokens = 0;
  for (const source of sources) {
    for (const path of source.paths) {
      if (seen.has(path)) continue;
      seen.add(path);
      const base = { path, source_kind: source.kind, source_name: source.name, commit_sha: commitSha };
      const doc = info.get(path) ?? { kind: 'not_found' as const };
      if (doc.kind !== 'ok') {
        entries.push({ ...base, tokens: null, truncated: false, status: 'skipped', skip_reason: doc.kind });
        continue;
      }
      if (totalTokens + doc.tokens > maxBlockTokens) {
        entries.push({
          ...base,
          tokens: doc.tokens,
          truncated: doc.truncated,
          status: 'skipped',
          skip_reason: 'budget',
        });
        continue;
      }
      totalTokens += doc.tokens;
      sent.push(path);
      entries.push({ ...base, tokens: doc.tokens, truncated: doc.truncated, status: 'sent' });
    }
  }
  return { entries, sent, totalTokens };
}

// ---------------------------------------------------------------- diff paths

const C_ESCAPES: Record<string, number> = {
  a: 7,
  b: 8,
  t: 9,
  n: 10,
  v: 11,
  f: 12,
  r: 13,
  '"': 34,
  '\\': 92,
};

const decoder = new TextDecoder('utf-8');

/**
 * Undo git's C-quoting of a path (`"docs/\320\277.md"` → `docs/п.md`): octal
 * escapes are raw bytes, decoded as UTF-8. Unquoted input is returned as is;
 * a malformed quoted string → null.
 */
export function unquoteGitPath(raw: string): string | null {
  if (!raw.startsWith('"')) return raw;
  if (raw.length < 2 || !raw.endsWith('"')) return null;
  const body = raw.slice(1, -1);
  const bytes: number[] = [];
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]!;
    if (ch !== '\\') {
      for (const b of encoder.encode(ch)) bytes.push(b);
      continue;
    }
    const next = body[i + 1];
    if (next === undefined) return null;
    if (next >= '0' && next <= '7') {
      const oct = body.slice(i + 1, i + 4);
      if (!/^[0-7]{3}$/.test(oct)) return null;
      bytes.push(parseInt(oct, 8) & 0xff);
      i += 3;
      continue;
    }
    const code = C_ESCAPES[next];
    if (code === undefined) return null;
    bytes.push(code);
    i += 1;
  }
  return decoder.decode(new Uint8Array(bytes));
}

/** `a/<p>` / `b/<p>` (after unquoting) → `<p>`; `/dev/null` → null. */
function stripSide(raw: string): string | null {
  const s = raw.endsWith('\t') ? raw.slice(0, -1) : raw;
  if (s === '/dev/null') return null;
  const p = unquoteGitPath(s);
  if (p === null) return null;
  if (p.startsWith('a/') || p.startsWith('b/')) return p.slice(2);
  return null;
}

/** `diff --git a/<p> b/<p>`: the path when both sides are equal (unambiguous). */
function diffGitPaths(rest: string): string[] {
  if (rest.startsWith('"')) {
    // Quoted: `"a/…" "b/…"` or `"a/…" b/…` — split after the closing quote.
    const end = findClosingQuote(rest);
    if (end < 0) return [];
    const left = stripSide(rest.slice(0, end + 1));
    const right = stripSide(rest.slice(end + 2));
    return [left, right].filter((p): p is string => p !== null);
  }
  if (rest.endsWith('"')) {
    const start = rest.lastIndexOf(' "');
    if (start < 0) return [];
    const left = stripSide(rest.slice(0, start));
    const right = stripSide(rest.slice(start + 1));
    return [left, right].filter((p): p is string => p !== null);
  }
  // Unquoted: `a/P b/P` — ambiguous with spaces unless both halves match.
  if (!rest.startsWith('a/') || (rest.length - 5) % 2 !== 0) return [];
  const half = (rest.length - 5) / 2;
  const left = rest.slice(2, 2 + half);
  const right = rest.slice(2 + half + 3);
  return rest.slice(2 + half, 2 + half + 3) === ' b/' && left === right ? [left] : [];
}

function findClosingQuote(s: string): number {
  for (let i = 1; i < s.length; i++) {
    if (s[i] === '\\') {
      i++;
      continue;
    }
    if (s[i] === '"') return i;
  }
  return -1;
}

/**
 * AC-17 / U3 — every path a unified diff adds, modifies, deletes, renames or
 * copies, read from the file headers only (`diff --git`, `rename|copy
 * from|to`, `---`, `+++`). C-quoted paths are unquoted. The diff is
 * author-controlled: it is clipped to `MAX_DIFF_SCAN_CHARS`, overlong header
 * lines are ignored, and no regex runs on unbounded text.
 */
export function changedDocPaths(rawDiff: string): Set<string> {
  const out = new Set<string>();
  const text = rawDiff.length > MAX_DIFF_SCAN_CHARS ? rawDiff.slice(0, MAX_DIFF_SCAN_CHARS) : rawDiff;
  let pos = 0;
  // Inside a hunk, a `+++ b/x` line is an added content line, not a header.
  let inHunk = false;
  while (pos < text.length) {
    let end = text.indexOf('\n', pos);
    if (end < 0) end = text.length;
    if (text.startsWith('diff --git ', pos)) inHunk = false;
    else if (text.startsWith('@@', pos)) inHunk = true;
    if (!inHunk && end - pos <= MAX_HEADER_LINE_CHARS) {
      collectHeaderPath(text.slice(pos, end).replace(/\r$/, ''), out);
    }
    pos = end + 1;
  }
  return out;
}

const SIDE_PREFIXES = ['rename from ', 'rename to ', 'copy from ', 'copy to '] as const;

function collectHeaderPath(line: string, out: Set<string>): void {
  if (line.startsWith('diff --git ')) {
    for (const p of diffGitPaths(line.slice('diff --git '.length))) out.add(p);
    return;
  }
  if (line.startsWith('--- ') || line.startsWith('+++ ')) {
    const p = stripSide(line.slice(4));
    if (p) out.add(p);
    return;
  }
  for (const prefix of SIDE_PREFIXES) {
    if (line.startsWith(prefix)) {
      const p = unquoteGitPath(line.slice(prefix.length));
      if (p) out.add(p);
      return;
    }
  }
}
