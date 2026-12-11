// Covers: buildDraft — kind selection (AC-1/2), no_patch (AC-6), agent_id (AC-5), diff rebuild.
import { describe, it, expect } from 'vitest';
import { buildDraft, slugify, type DraftFinding } from './draft.js';
import { validateCase } from './validation.js';

const T1 = new Date('2026-01-01T00:00:00Z');
const T2 = new Date('2026-01-02T00:00:00Z');
const finding = (o: Partial<DraftFinding> = {}): DraftFinding => ({
  id: 'f1',
  file: 'a.ts',
  startLine: 2,
  endLine: 2,
  title: 'SQL injection in query!',
  severity: 'high',
  category: 'security',
  acceptedAt: T1,
  dismissedAt: null,
  ...o,
});
const pr = { title: 'PR', body: null };
const files = [
  { path: 'a.ts', patch: '@@ -1,1 +1,2 @@\n x\n+y' },
  { path: 'bin.png', patch: null },
];
const run = (f: DraftFinding, agentId: string | null = 'ag1', prFiles = files) =>
  buildDraft({ finding: f, review: { agentId }, pr, prFiles });

describe('buildDraft', () => {
  it('maps triage state to expectation kind, later timestamp wins', () => {
    // Expected: accepted -> must_find.
    expect(run(finding())).toMatchObject({ expectations: [{ kind: 'must_find', start_line: 2, severity: 'high' }] });
    // Expected: dismissed -> must_not_flag.
    expect(run(finding({ acceptedAt: null, dismissedAt: T1 }))).toMatchObject({
      expectations: [{ kind: 'must_not_flag' }],
    });
    // Expected: both set -> later (dismissed) wins; and reverse.
    expect(run(finding({ acceptedAt: T1, dismissedAt: T2 }))).toMatchObject({ expectations: [{ kind: 'must_not_flag' }] });
    expect(run(finding({ acceptedAt: T2, dismissedAt: T1 }))).toMatchObject({ expectations: [{ kind: 'must_find' }] });
    // Expected: neither -> untriaged error.
    expect(run(finding({ acceptedAt: null }))).toEqual({ error: 'untriaged' });
  });

  it('rebuilds a diff that passes validation, with slug name, meta and agent', () => {
    // Expected: draft carries agent_id, slug, meta, source id, and validates cleanly.
    const d = run(finding());
    expect(d).toMatchObject({ agent_id: 'ag1', name: 'sql-injection-in-query', source_finding_id: 'f1' });
    if ('error' in d) throw new Error('unexpected');
    expect(d.input_meta).toEqual({ title: 'PR', body: null });
    expect(d.input_diff).toContain('diff --git a/a.ts b/a.ts');
    expect(d.input_diff).not.toContain('bin.png');
    expect(validateCase({ name: d.name, input_diff: d.input_diff, expectations: d.expectations })).toEqual([]);
  });

  it('omits agent_id without an agent and errors when the cited file has no patch', () => {
    // Expected: no agent -> no agent_id key.
    expect(run(finding(), null)).not.toHaveProperty('agent_id');
    // Expected: cited file without patch or missing -> no_patch.
    expect(run(finding({ file: 'bin.png' }))).toEqual({ error: 'no_patch' });
    expect(run(finding({ file: 'gone.ts' }))).toEqual({ error: 'no_patch' });
  });

  it('slugifies degenerate titles', () => {
    // Expected: punctuation-only title falls back.
    expect(slugify('!!!')).toBe('eval-case');
  });
});
