import { describe, expect, it } from 'vitest';
import { meetsSeverity, parsePr, parseRepo, parseRunId, severityRank } from '../src/domain/args.js';
import { ToolError } from '../src/domain/errors.js';

describe('parseRepo', () => {
  it('parses owner/name', () => {
    expect(parseRepo(' acme/payments-api ')).toEqual({ owner: 'acme', name: 'payments-api', fullName: 'acme/payments-api' });
    expect(parseRepo('a/b.c_d-e').name).toBe('b.c_d-e');
  });

  it.each([
    '',
    'acme',
    'acme/',
    '/repo',
    'acme/repo/extra',
    '-acme/repo',
    'ac me/repo',
    'acme/..',
    'acme/.',
    `${'a'.repeat(40)}/repo`,
    `acme/${'r'.repeat(101)}`,
    'https://github.com/acme/repo',
    42,
    null,
  ])('rejects %s with the catalog message', (input) => {
    expect(() => parseRepo(input)).toThrow(ToolError);
    expect(() => parseRepo(input)).toThrow(/repo must be "owner\/name"/);
  });

  it('clips and one-lines the echoed value', () => {
    try {
      parseRepo(`bad\nvalue ${'x'.repeat(500)}`);
      expect.unreachable();
    } catch (err) {
      const message = (err as Error).message;
      expect(message).not.toContain('\n');
      expect(message.length).toBeLessThan(140);
    }
  });
});

describe('parsePr', () => {
  it('accepts positive integers and numeric strings', () => {
    expect(parsePr(12)).toBe(12);
    expect(parsePr('7')).toBe(7);
  });

  it.each([0, -1, 1.5, Number.NaN, '12a', '', 2 ** 31, null])('rejects %s', (input) => {
    expect(() => parsePr(input)).toThrow('pr must be a positive PR number.');
  });
});

describe('parseRunId', () => {
  it('accepts a uuid and lower-cases it', () => {
    expect(parseRunId('0F8FAD5B-D9CB-469F-A165-70867728950E')).toBe('0f8fad5b-d9cb-469f-a165-70867728950e');
  });

  it.each(['', 'run-1', '../runs', '0f8fad5b-d9cb-469f-a165-70867728950e/trace', 5])('rejects %s', (input) => {
    expect(() => parseRunId(input)).toThrow('run_id must be the uuid returned by run_agent_on_pr.');
  });
});

describe('severity order', () => {
  it('ranks CRITICAL first and filters by minimum', () => {
    expect(severityRank('CRITICAL')).toBeLessThan(severityRank('WARNING'));
    expect(meetsSeverity('CRITICAL', 'WARNING')).toBe(true);
    expect(meetsSeverity('SUGGESTION', 'WARNING')).toBe(false);
    expect(meetsSeverity('SUGGESTION', 'SUGGESTION')).toBe(true);
  });
});
