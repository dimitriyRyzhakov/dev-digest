import { describe, it, expect } from 'vitest';
import { BlastRadius } from '@devdigest/shared';
import {
  toBlastRadius,
  blastSummary,
  parsePrNumbers,
  firstSentence,
  selectPriorPrs,
  type BlastCallerInput,
  type BlastIndexInput,
} from '../src/modules/blast/domain.js';
import { HISTORY_LIMITS } from '../src/modules/blast/constants.js';

const caller = (over: Partial<BlastCallerInput>): BlastCallerInput => ({
  file: 'src/x.ts',
  symbol: 'caller',
  viaSymbol: 'foo',
  viaFile: 'src/a.ts',
  line: 1,
  rank: 0,
  ...over,
});

describe('toBlastRadius', () => {
  it('groups callers by (viaFile, viaSymbol), unions + sorts facts, orders groups and callers', () => {
    const input: BlastIndexInput = {
      changedSymbols: [
        { file: 'src/a.ts', name: 'foo', kind: 'function' },
        { file: 'src/b.ts', name: 'foo', kind: 'function' },
        { file: 'src/a.ts', name: 'bar', kind: 'const' },
      ],
      callers: [
        caller({ file: 'src/r2.ts', symbol: 'h2', line: 9, rank: 0.2 }),
        caller({ file: 'src/r1.ts', symbol: 'h1', line: 4, rank: 0.2 }),
        caller({ file: 'src/r1.ts', symbol: 'h0', line: 2, rank: 0.2 }),
        caller({ file: 'src/top.ts', symbol: 'top', viaFile: 'src/b.ts', rank: 0.9 }),
        caller({ file: 'src/r3.ts', symbol: 'h3', viaSymbol: 'bar', rank: 0.2 }),
      ],
      factsByFile: {
        'src/r1.ts': { endpoints: ['POST /b', 'GET /a'], crons: ['0 * * * *'] },
        'src/r2.ts': { endpoints: ['GET /a'], crons: [] },
        'src/top.ts': { endpoints: [], crons: [] },
      },
      degraded: false,
    };
    const out = toBlastRadius(input);
    expect(() => BlastRadius.parse(out)).not.toThrow();
    expect(out.changed_symbols).toHaveLength(3);
    // b.ts#foo (rank .9) first; then bar < foo by name at equal rank .2.
    expect(out.downstream.map((d) => d.symbol)).toEqual(['foo', 'bar', 'foo']);
    const aFoo = out.downstream[2]!;
    expect(aFoo.callers).toEqual([
      { name: 'h0', file: 'src/r1.ts', line: 2 },
      { name: 'h1', file: 'src/r1.ts', line: 4 },
      { name: 'h2', file: 'src/r2.ts', line: 9 },
    ]);
    expect(aFoo.endpoints_affected).toEqual(['GET /a', 'POST /b']);
    expect(aFoo.crons_affected).toEqual(['0 * * * *']);
    expect(out.downstream[0]!.callers).toEqual([{ name: 'top', file: 'src/top.ts', line: 1 }]);
    expect(out.summary).toBe('3 changed symbols, 5 callers, 2 endpoints, 1 cron affected.');
    expect(out.degraded).toBe(false);
    expect(out.reason).toBeUndefined();
  });

  it('ripgrep input without factsByFile → empty endpoints / crons', () => {
    const out = toBlastRadius({
      changedSymbols: [{ file: 'src/a.ts', name: 'foo', kind: 'function' }],
      callers: [caller({})],
      degraded: true,
      reason: 'flag_off',
    });
    expect(out.downstream[0]!.endpoints_affected).toEqual([]);
    expect(out.downstream[0]!.crons_affected).toEqual([]);
    expect(out.summary).toBe('1 changed symbols, 1 callers, 0 endpoints, 0 cron affected. (index: flag_off)');
    expect(out.degraded).toBe(true);
    expect(out.reason).toBe('flag_off');
  });

  it('empty input → no downstream, "no callers" summary, degraded suffix passthrough', () => {
    const out = toBlastRadius({ changedSymbols: [], callers: [], degraded: true, reason: 'index_partial' });
    expect(out.downstream).toEqual([]);
    expect(out.summary).toBe('0 changed symbols, no downstream callers found. (index: index_partial)');
    expect(out.reason).toBe('index_partial');
  });

  it('omits degraded / reason when the input has none', () => {
    const out = toBlastRadius({ changedSymbols: [], callers: [] });
    expect('degraded' in out).toBe(false);
    expect('reason' in out).toBe(false);
    expect(out.summary).toBe('0 changed symbols, no downstream callers found.');
  });

  it('declaring file is never among its own callers', () => {
    const out = toBlastRadius({
      changedSymbols: [
        { file: 'src/a.ts', name: 'foo', kind: 'function' },
        { file: 'src/b.ts', name: 'bar', kind: 'function' },
      ],
      callers: [
        caller({ file: 'src/a.ts', symbol: 'self', line: 3 }),
        caller({ file: 'src/x.ts', symbol: 'ext', line: 7 }),
        // `bar` has only a self-file caller → no downstream group at all.
        caller({ file: 'src/b.ts', symbol: 'selfBar', viaSymbol: 'bar', viaFile: 'src/b.ts' }),
      ],
      factsByFile: { 'src/a.ts': { endpoints: ['GET /self'], crons: [] } },
    });
    expect(out.downstream).toHaveLength(1);
    expect(out.downstream[0]!.symbol).toBe('foo');
    expect(out.downstream[0]!.callers).toEqual([{ name: 'ext', file: 'src/x.ts', line: 7 }]);
    expect(out.downstream[0]!.endpoints_affected).toEqual([]);
    expect(out.summary).toBe('2 changed symbols, 1 callers, 0 endpoints, 0 cron affected.');
  });
});

describe('blastSummary', () => {
  it('counts unique endpoints / crons across groups', () => {
    const d = [
      { symbol: 'a', callers: [{ name: 'x', file: 'f', line: 1 }], endpoints_affected: ['GET /a'], crons_affected: ['c'] },
      { symbol: 'b', callers: [{ name: 'y', file: 'g', line: 1 }], endpoints_affected: ['GET /a', 'GET /b'], crons_affected: ['c'] },
    ];
    expect(blastSummary(2, d)).toBe('2 changed symbols, 2 callers, 2 endpoints, 1 cron affected.');
  });
});

describe('parsePrNumbers', () => {
  it('reads squash and merge subjects', () => {
    expect(parsePrNumbers('feat: thing (#123)')).toEqual([123]);
    expect(parsePrNumbers('Merge pull request #45 from acme/branch')).toEqual([45]);
    expect(parsePrNumbers('no refs here #7')).toEqual([]);
  });

  it('ignores references past the clip length', () => {
    const subject = `${'x'.repeat(HISTORY_LIMITS.subjectParseChars)} (#9)`;
    expect(parsePrNumbers(subject)).toEqual([]);
  });

  it('ReDoS guard: 65k adversarial subject in under 50 ms', () => {
    const evil = '(#'.repeat(32_000) + '1'.repeat(1_000);
    const start = performance.now();
    parsePrNumbers(evil);
    parsePrNumbers('Merge pull request #'.repeat(3_300));
    expect(performance.now() - start).toBeLessThan(50);
  });
});

describe('firstSentence', () => {
  it('returns the first sentence, whitespace-collapsed', () => {
    expect(firstSentence('Fix the limiter.\n\nAlso tidy docs.')).toBe('Fix the limiter.');
    expect(firstSentence('  Adds\n  a cache!  More text')).toBe('Adds a cache!');
    expect(firstSentence('v1.2 bump without a stop')).toBe('v1.2 bump without a stop');
    expect(firstSentence(null)).toBe('');
  });

  it('caps notes at HISTORY_LIMITS.notesChars', () => {
    expect(firstSentence('a'.repeat(1_000)).length).toBe(HISTORY_LIMITS.notesChars);
  });

  it('ReDoS guard: 65k adversarial body in under 50 ms', () => {
    const evil = ' .'.repeat(32_500) + 'x';
    const start = performance.now();
    firstSentence(evil);
    firstSentence('a '.repeat(32_500));
    expect(performance.now() - start).toBeLessThan(50);
  });
});

describe('selectPriorPrs', () => {
  const commit = (message: string, files: string[], date = '2026-11-01T00:00:00Z') => ({
    sha: message,
    message,
    date,
    files,
  });

  it('excludes the current PR, keeps the newest N distinct numbers, overlaps only changed files', () => {
    const commits = [
      commit('current (#10)', ['src/a.ts']),
      commit('six (#6)', ['src/a.ts', 'src/unrelated.ts'], '2026-11-06T00:00:00Z'),
      commit('five (#5)', ['src/b.ts']),
      commit('six again (#6)', ['src/b.ts'], '2026-10-01T00:00:00Z'),
      commit('four (#4)', ['src/a.ts']),
      commit('no number', ['src/a.ts']),
      commit('three (#3)', ['src/a.ts']),
      commit('two (#2)', ['src/a.ts']),
      commit('one (#1)', ['src/a.ts']),
    ];
    const out = selectPriorPrs(commits, 10, ['src/a.ts', 'src/b.ts'], 5);
    expect(out.map((p) => p.number)).toEqual([6, 5, 4, 3, 2]);
    expect(out[0]).toEqual({ number: 6, date: '2026-11-06T00:00:00Z', filesOverlap: ['src/a.ts', 'src/b.ts'] });
  });
});
