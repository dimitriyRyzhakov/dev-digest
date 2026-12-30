import { describe, it, expect } from 'vitest';
import type { AgentColumn, FindingRecord } from '@devdigest/shared';
import { buildLocationGroups, findingsMatch } from '../src/modules/reviews/domain.js';

function finding(over: Partial<FindingRecord> & { id: string }): FindingRecord {
  const start = over.start_line ?? 10;
  return {
    severity: 'WARNING',
    category: 'bug',
    title: 'Some title',
    file: 'a.ts',
    start_line: start,
    end_line: start,
    rationale: 'because',
    confidence: 0.9,
    review_id: 'rev',
    accepted_at: null,
    dismissed_at: null,
    ...over,
  };
}

function column(name: string, findings: FindingRecord[], over: Partial<AgentColumn> = {}): AgentColumn {
  return {
    run_id: `run-${name}`,
    agent_id: `agent-${name}`,
    agent_name: name,
    provider: 'openai',
    model: 'gpt-4.1',
    status: 'done',
    error: null,
    verdict: null,
    score: null,
    summary: null,
    duration_ms: null,
    cost_usd: null,
    findings,
    ...over,
  };
}

describe('findingsMatch — spec examples', () => {
  it('similar title, other category → same group', () => {
    const a = finding({ id: 'a', start_line: 28, category: 'style', title: 'Extract magic number 3600' });
    const b = finding({ id: 'b', start_line: 28, category: 'bug', title: 'Magic number 3600' });
    expect(findingsMatch(a, b)).toBe(true);
  });

  it('same category, overlapping lines, other title → same group', () => {
    const a = finding({ id: 'a', start_line: 52, title: 'Retry-After header omitted on 429' });
    const b = finding({ id: 'b', start_line: 50, end_line: 55, title: '429 body has no error code' });
    expect(findingsMatch(a, b)).toBe(true);
  });

  it('other category and other title on one line → different problems', () => {
    const a = finding({ id: 'a', start_line: 52, title: 'Retry-After header omitted on 429' });
    const b = finding({ id: 'b', start_line: 52, category: 'perf', title: 'Redis round-trip per request' });
    expect(findingsMatch(a, b)).toBe(false);
  });

  it('no shared line → different groups', () => {
    const a = finding({ id: 'a', start_line: 10, end_line: 11, title: 'Missing null check' });
    const b = finding({ id: 'b', start_line: 12, title: 'Missing null check' });
    expect(findingsMatch(a, b)).toBe(false);
  });
});

describe('findingsMatch — titles', () => {
  const pair = (a: string, b: string) =>
    findingsMatch(
      finding({ id: 'a', category: 'bug', title: a }),
      finding({ id: 'b', category: 'style', title: b }),
    );

  it('ignores a difference after character 300', () => {
    const shared = 'word '.repeat(60); // exactly 300 characters
    expect(pair(`${shared}alpha beta gamma`, `${shared}delta omega sigma`)).toBe(true);
    // The same tails alone share nothing.
    expect(pair('alpha beta gamma', 'delta omega sigma')).toBe(false);
  });

  it('never treats titles without comparable words as similar', () => {
    expect(pair('a b !!', 'a b !!')).toBe(false);
  });

  it('another file never matches', () => {
    expect(findingsMatch(finding({ id: 'a' }), finding({ id: 'b', file: 'b.ts' }))).toBe(false);
  });
});

describe('buildLocationGroups', () => {
  it('joins a chain A–B–C into one group although A and C share no line', () => {
    const a = finding({ id: 'a', start_line: 1, end_line: 5 });
    const c = finding({ id: 'c', start_line: 8, end_line: 12 });
    const b = finding({ id: 'b', start_line: 5, end_line: 8 });
    expect(findingsMatch(a, c)).toBe(false);
    expect(buildLocationGroups([column('A', [a]), column('C', [c]), column('B', [b])])).toHaveLength(1);
  });

  it('puts every finding in exactly one group, sorted by file then line', () => {
    const groups = buildLocationGroups([
      column('A', [
        finding({ id: '1', file: 'b.ts', start_line: 3, title: 'Third' }),
        finding({ id: '2', file: 'a.ts', start_line: 40, title: 'Second' }),
      ]),
      column('B', [
        finding({ id: '3', file: 'a.ts', start_line: 7, title: 'First' }),
        finding({ id: '4', file: 'b.ts', start_line: 3, title: 'Third again' }),
      ]),
    ]);
    expect(groups.map((g) => [g.file, g.line])).toEqual([
      ['a.ts', 7],
      ['a.ts', 40],
      ['b.ts', 3],
    ]);
    const flagged = groups.flatMap((g) => g.takes.filter((t) => t.note !== null).map((t) => t.note));
    expect(flagged.sort()).toEqual(['First', 'Second', 'Third', 'Third again']);
  });

  it('uses the highest severity, then the lowest line, for the title, line and take', () => {
    const [group] = buildLocationGroups([
      column('A', [
        finding({ id: '1', severity: 'SUGGESTION', start_line: 10, end_line: 20, title: 'Low' }),
        finding({ id: '2', severity: 'CRITICAL', start_line: 14, title: 'High' }),
        finding({ id: '3', severity: 'CRITICAL', start_line: 12, title: 'High and earlier' }),
      ]),
      column('B', [finding({ id: '4', severity: 'WARNING', start_line: 11, title: 'Middle' })]),
    ]);
    expect(group).toMatchObject({ line: 12, title: 'High and earlier' });
    expect(group!.takes.map((t) => [t.verdict, t.note])).toEqual([
      ['CRITICAL', 'High and earlier'],
      ['WARNING', 'Middle'],
    ]);
  });

  it('gives agents without a finding "ignored" when done, else their status', () => {
    const [group] = buildLocationGroups([
      column('flagged', [finding({ id: '1', title: 'Bug here' })]),
      column('done', []),
      column('running', [], { status: 'running' }),
      column('failed', [], { status: 'failed' }),
      column('cancelled', [], { status: 'cancelled', agent_id: null, agent_name: null }),
    ]);
    expect(group!.takes).toEqual([
      { run_id: 'run-flagged', agent_id: 'agent-flagged', persona: 'flagged', verdict: 'WARNING', note: 'Bug here' },
      { run_id: 'run-done', agent_id: 'agent-done', persona: 'done', verdict: 'ignored', note: null },
      { run_id: 'run-running', agent_id: 'agent-running', persona: 'running', verdict: 'running', note: null },
      { run_id: 'run-failed', agent_id: 'agent-failed', persona: 'failed', verdict: 'failed', note: null },
      { run_id: 'run-cancelled', agent_id: null, persona: null, verdict: 'cancelled', note: null },
    ]);
  });

  it('returns no groups without findings', () => {
    expect(buildLocationGroups([column('A', []), column('B', [])])).toEqual([]);
  });
});
