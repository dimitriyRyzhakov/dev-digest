import { describe, it, expect } from 'vitest';
import { renderProjectDocBlock } from '@devdigest/reviewer-core';
import {
  categoryOf,
  changedDocPaths,
  planProjectContext,
  sortPathsBytewise,
  truncateDoc,
  unquoteGitPath,
  type DocInfo,
} from '../src/modules/project-context/domain.js';
import { MAX_DOC_TOKENS, TRUNCATION_MARKER } from '../src/modules/project-context/constants.js';
import { TiktokenTokenizer } from '../src/adapters/tokenizer/index.js';

const tok = new TiktokenTokenizer();
const count = (s: string) => tok.count(s);

describe('categoryOf (AC-3)', () => {
  it.each([
    ['specs/a.md', 'specs'],
    ['server/specs/M1-x.md', 'specs'],
    ['docs/specs/x.md', 'specs'],
    ['docs/arch.md', 'docs'],
    ['Docs/arch.md', 'docs'],
    ['docs/INSIGHTS.md', 'docs'],
    ['insights/x.md', 'insights'],
    ['INSIGHTS.md', 'insights'],
    ['server/INSIGHTS.md', 'insights'],
    ['README.md', 'other'],
    ['specs.md', 'other'],
    ['mydocs/x.md', 'other'],
  ])('%s → %s', (path, cat) => {
    expect(categoryOf(path)).toBe(cat);
  });
});

describe('sortPathsBytewise (AC-2, AC-4)', () => {
  it('sorts by UTF-8 bytes (uppercase before lowercase, Cyrillic after ASCII)', () => {
    expect(sortPathsBytewise(['b.md', 'docs/я.md', 'B.md', 'docs/a.md', 'a.md'])).toEqual([
      'B.md',
      'a.md',
      'b.md',
      'docs/a.md',
      'docs/я.md',
    ]);
  });

  it('orders an astral char after a high BMP char (byte order, not UTF-16)', () => {
    expect(sortPathsBytewise(['\u{1F600}.md', 'Ａ.md'])).toEqual(['Ａ.md', '\u{1F600}.md']);
  });
});

describe('truncateDoc (AC-19, AC-7)', () => {
  const render = (path: string) => (text: string) => renderProjectDocBlock({ path, text });

  it('keeps a small doc whole; tokens = tokens of the rendered block', () => {
    const r = truncateDoc('# Rules\nNo api → db imports.\n', count, render('docs/a.md'));
    expect(r.truncated).toBe(false);
    expect(r.text).toBe('# Rules\nNo api → db imports.\n');
    expect(r.tokens).toBe(count(renderProjectDocBlock({ path: 'docs/a.md', text: r.text })));
  });

  it('cuts a big doc to ≤ 8 000 tokens and ends it with the marker line', () => {
    const text = Array.from({ length: 6000 }, (_, i) => `line ${i} with some words`).join('\n');
    const r = truncateDoc(text, count, render('docs/big.md'));
    expect(r.truncated).toBe(true);
    expect(r.text.endsWith(`\n${TRUNCATION_MARKER}`)).toBe(true);
    expect(r.tokens).toBeLessThanOrEqual(MAX_DOC_TOKENS);
    expect(r.tokens).toBeGreaterThan(MAX_DOC_TOKENS - 50);
    expect(r.tokens).toBe(count(renderProjectDocBlock({ path: 'docs/big.md', text: r.text })));
    expect(text.startsWith(r.text.slice(0, -TRUNCATION_MARKER.length - 1))).toBe(true);
  });

  it('never splits a surrogate pair', () => {
    const text = '\u{1F600}'.repeat(100);
    // Budget = 21 body chars + newline + marker: a cut at 21 would split a pair.
    const r = truncateDoc(text, (s) => s.length, (s) => s, 22 + TRUNCATION_MARKER.length);
    expect(r.truncated).toBe(true);
    const body = r.text.slice(0, -TRUNCATION_MARKER.length - 1);
    expect(body.length % 2).toBe(0);
  });
});

describe('planProjectContext (AC-14, AC-15, AC-20, AC-21)', () => {
  const ok = (tokens: number, truncated = false): DocInfo => ({ kind: 'ok', tokens, truncated });

  it('keeps agent then skill order, dedupes at the first position with its source', () => {
    const info = new Map<string, DocInfo>([
      ['a.md', ok(10)],
      ['b.md', ok(20)],
      ['c.md', ok(30)],
    ]);
    const plan = planProjectContext(
      [
        { kind: 'agent', name: 'Reviewer', paths: ['b.md', 'a.md'] },
        { kind: 'skill', name: 'Sec', paths: ['a.md', 'c.md'] },
        { kind: 'skill', name: 'Arch', paths: ['c.md', 'b.md'] },
      ],
      info,
      'sha1',
    );
    expect(plan.sent).toEqual(['b.md', 'a.md', 'c.md']);
    expect(plan.entries.map((e) => [e.path, e.source_kind, e.source_name])).toEqual([
      ['b.md', 'agent', 'Reviewer'],
      ['a.md', 'agent', 'Reviewer'],
      ['c.md', 'skill', 'Sec'],
    ]);
    expect(plan.totalTokens).toBe(60);
    expect(plan.entries.every((e) => e.commit_sha === 'sha1' && e.status === 'sent')).toBe(true);
  });

  it('skips a doc over the block budget and still sends a later small one', () => {
    const info = new Map<string, DocInfo>([
      ['a.md', ok(9000)],
      ['big.md', ok(8000, true)],
      ['b.md', ok(5000)],
      ['small.md', ok(1500)],
    ]);
    const plan = planProjectContext(
      [{ kind: 'agent', name: 'A', paths: ['a.md', 'big.md', 'b.md', 'small.md'] }],
      info,
      null,
    );
    expect(plan.sent).toEqual(['a.md', 'b.md', 'small.md']);
    const big = plan.entries.find((e) => e.path === 'big.md')!;
    expect(big).toMatchObject({ status: 'skipped', skip_reason: 'budget', tokens: 8000, truncated: true });
    expect(plan.totalTokens).toBe(15500);
  });

  it('sends a doc that lands exactly on the 16 000-token budget; skips the next one even by 1 token (AC-20)', () => {
    const info = new Map<string, DocInfo>([
      ['a.md', ok(8000)],
      ['b.md', ok(8000)],
      ['c.md', ok(1)],
    ]);
    const plan = planProjectContext([{ kind: 'agent', name: 'A', paths: ['a.md', 'b.md', 'c.md'] }], info, 'sha');
    expect(plan.sent).toEqual(['a.md', 'b.md']);
    expect(plan.totalTokens).toBe(16000);
    expect(plan.entries[2]).toMatchObject({ path: 'c.md', status: 'skipped', skip_reason: 'budget' });
  });

  it('a skipped (budget) doc attached again by a skill is not retried or listed twice (AC-15, AC-20)', () => {
    const info = new Map<string, DocInfo>([
      ['big.md', ok(9000)],
      ['huge.md', ok(8000)],
    ]);
    const plan = planProjectContext(
      [
        { kind: 'agent', name: 'A', paths: ['big.md', 'huge.md'] },
        { kind: 'skill', name: 'S', paths: ['huge.md'] },
      ],
      info,
      'sha',
    );
    expect(plan.entries.filter((e) => e.path === 'huge.md')).toHaveLength(1);
    expect(plan.entries[1]).toMatchObject({ source_kind: 'agent', skip_reason: 'budget' });
  });

  it('nothing attached → empty plan (AC-24)', () => {
    expect(planProjectContext([], new Map(), 'sha')).toEqual({ entries: [], sent: [], totalTokens: 0 });
    expect(planProjectContext([{ kind: 'agent', name: 'A', paths: [] }], new Map(), null).entries).toEqual([]);
  });

  it('skips unreadable docs with their reason; unknown path → not_found', () => {
    const info = new Map<string, DocInfo>([
      ['bin.md', { kind: 'binary' }],
      ['huge.md', { kind: 'too_large' }],
    ]);
    const plan = planProjectContext(
      [{ kind: 'skill', name: 'S', paths: ['bin.md', 'huge.md', 'gone.md'] }],
      info,
      'sha',
    );
    expect(plan.sent).toEqual([]);
    expect(plan.entries.map((e) => [e.status, e.skip_reason, e.tokens])).toEqual([
      ['skipped', 'binary', null],
      ['skipped', 'too_large', null],
      ['skipped', 'not_found', null],
    ]);
  });
});

describe('unquoteGitPath', () => {
  it('decodes octal UTF-8 bytes and C escapes', () => {
    expect(unquoteGitPath('"docs/\\320\\277\\320\\273\\320\\260\\320\\275.md"')).toBe('docs/план.md');
    expect(unquoteGitPath('"a\\"b\\\\c\\td.md"')).toBe('a"b\\c\td.md');
    expect(unquoteGitPath('plain.md')).toBe('plain.md');
    expect(unquoteGitPath('"broken\\')).toBeNull();
  });
});

describe('changedDocPaths (AC-17)', () => {
  it('finds modified, added, deleted and renamed paths', () => {
    const diff = [
      'diff --git a/docs/arch.md b/docs/arch.md',
      'index 1..2 100644',
      '--- a/docs/arch.md',
      '+++ b/docs/arch.md',
      '@@ -1 +1 @@',
      '-old',
      '+new',
      '+++ b/not-a-header.md',
      'diff --git a/specs/new.md b/specs/new.md',
      'new file mode 100644',
      '--- /dev/null',
      '+++ b/specs/new.md',
      '@@ -0,0 +1 @@',
      '+x',
      'diff --git a/specs/gone.md b/specs/gone.md',
      'deleted file mode 100644',
      '--- a/specs/gone.md',
      '+++ /dev/null',
      '@@ -1 +0,0 @@',
      '-x',
      'diff --git a/docs/old name.md b/docs/new name.md',
      'similarity index 100%',
      'rename from docs/old name.md',
      'rename to docs/new name.md',
    ].join('\n');
    const paths = changedDocPaths(diff);
    expect([...paths].sort()).toEqual(
      ['docs/arch.md', 'docs/new name.md', 'docs/old name.md', 'specs/gone.md', 'specs/new.md'].sort(),
    );
    expect(paths.has('not-a-header.md')).toBe(false);
  });

  it('unquotes Cyrillic (C-quoted) header paths', () => {
    const diff = [
      'diff --git "a/docs/\\320\\277.md" "b/docs/\\320\\277.md"',
      '--- "a/docs/\\320\\277.md"',
      '+++ "b/docs/\\320\\277.md"',
      '@@ -1 +1 @@',
      '-a',
      '+b',
      'diff --git "a/specs/\\321\\217.md" "b/specs/\\321\\226.md"',
      'similarity index 100%',
      'rename from "specs/\\321\\217.md"',
      'rename to "specs/\\321\\226.md"',
    ].join('\n');
    expect([...changedDocPaths(diff)].sort()).toEqual(['docs/п.md', 'specs/я.md', 'specs/і.md'].sort());
  });

  it('a mode-only change is found from the diff --git line', () => {
    const diff = 'diff --git a/docs/x.md b/docs/x.md\nold mode 100644\nnew mode 100755\n';
    expect([...changedDocPaths(diff)]).toEqual(['docs/x.md']);
  });

  it('handles a 65k adversarial diff within a time budget', () => {
    const adversarial =
      'diff --git ' + '"a/'.repeat(10_000) + '\n' + '--- "' + '\\'.repeat(30_000) + '\n' + 'rename from "' + '\\1'.repeat(12_000);
    const start = performance.now();
    changedDocPaths(adversarial);
    changedDocPaths('+++ b/' + 'a '.repeat(32_000));
    expect(performance.now() - start).toBeLessThan(200);
  });
});
