import { describe, expect, it } from 'vitest';
import { POLL_MS, WAIT_MS, isLoopbackHost, parseConfig } from '../src/config.js';

describe('parseConfig', () => {
  it('uses loopback defaults', () => {
    expect(parseConfig({})).toEqual({
      ok: true,
      config: { apiUrl: 'http://127.0.0.1:3001', waitMs: WAIT_MS.default, pollMs: POLL_MS.default, blastRadius: false, structured: false },
    });
  });

  it.each(['http://localhost:3001', 'http://127.0.0.1:4001/', 'https://[::1]:3001', 'http://127.1.2.3'])(
    'accepts loopback url %s',
    (url) => {
      const result = parseConfig({ DEVDIGEST_API_URL: url });
      expect(result.ok).toBe(true);
    },
  );

  it.each([
    'http://example.com:3001',
    'http://10.0.0.5:3001',
    'http://127.0.0.1.evil.com',
    'http://localhost.evil.com',
    'ftp://127.0.0.1',
    'http://user:pw@127.0.0.1:3001',
    'http://127.0.0.1:3001/api',
    'not a url',
  ])('rejects %s', (url) => {
    const result = parseConfig({ DEVDIGEST_API_URL: url });
    expect(result.ok).toBe(false);
  });

  it.each([
    ['http://[::1]:3001', true],
    ['http://[::ffff:7f00:1]:3001', false],
    ['http://127.0.0.1.nip.io:3001', false],
    ['http://0.0.0.0:3001', false],
    ['http://u@127.0.0.1:3001', false],
  ])('loopback table: %s → ok=%s', (url, ok) => {
    expect(parseConfig({ DEVDIGEST_API_URL: url }).ok).toBe(ok);
  });

  it('strips a trailing slash to the origin', () => {
    const result = parseConfig({ DEVDIGEST_API_URL: 'http://localhost:3001/' });
    expect(result.ok && result.config.apiUrl).toBe('http://localhost:3001');
  });

  it('clamps wait and poll into range', () => {
    const low = parseConfig({ DEVDIGEST_MCP_WAIT_MS: '5', DEVDIGEST_MCP_POLL_MS: '1' });
    const high = parseConfig({ DEVDIGEST_MCP_WAIT_MS: '99999999', DEVDIGEST_MCP_POLL_MS: '99999' });
    expect(low.ok && [low.config.waitMs, low.config.pollMs]).toEqual([WAIT_MS.min, POLL_MS.min]);
    expect(high.ok && [high.config.waitMs, high.config.pollMs]).toEqual([WAIT_MS.max, POLL_MS.max]);
  });

  it('rejects a non-numeric wait', () => {
    expect(parseConfig({ DEVDIGEST_MCP_WAIT_MS: '2m' }).ok).toBe(false);
  });

  it.each([
    ['1', true],
    ['true', true],
    ['0', false],
    ['', false],
  ])('blast radius flag %s → %s', (value, expected) => {
    const result = parseConfig({ DEVDIGEST_MCP_BLAST_RADIUS: value });
    expect(result.ok && result.config.blastRadius).toBe(expected);
  });

  it.each([
    ['1', true],
    ['TRUE', true],
    ['0', false],
    ['', false],
  ])('structured flag %s → %s', (value, expected) => {
    const result = parseConfig({ DEVDIGEST_MCP_STRUCTURED: value });
    expect(result.ok && result.config.structured).toBe(expected);
  });
});

describe('isLoopbackHost', () => {
  it('matches only loopback names', () => {
    expect(isLoopbackHost('LOCALHOST')).toBe(true);
    expect(isLoopbackHost('[::1]')).toBe(true);
    expect(isLoopbackHost('0.0.0.0')).toBe(false);
  });
});
