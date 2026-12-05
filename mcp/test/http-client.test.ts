import { createServer as createHttpServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createHttpApi } from '../src/api/http-client.js';
import { ApiError, ApiUnavailableError } from '../src/domain/errors.js';

const BASE = 'http://127.0.0.1:3001';
const PR_ID = '11111111-1111-4111-8111-111111111111';
const RUN_ID = '22222222-2222-4222-8222-222222222222';
const AGENT_ID = '33333333-3333-4333-8333-333333333333';

interface Call {
  url: string;
  init: RequestInit | undefined;
}

function fakeFetch(status: number, body: string, calls: Call[] = []): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    return new Response(body, { status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
}

const prRef = { repo_id: 'r1', pr_id: PR_ID, number: 12, title: 'T', head_sha: 'abc', status: 'open' };

const runResult = {
  run: {
    run_id: RUN_ID,
    agent_id: AGENT_ID,
    agent_name: 'Security',
    provider: 'openrouter',
    model: 'm',
    status: 'running',
    error: null,
    duration_ms: null,
    tokens_in: null,
    tokens_out: null,
    cost_usd: null,
    findings_count: null,
    grounding: null,
    ran_at: null,
    score: null,
    blockers: null,
  },
  review: null,
};

let server: Server | undefined;
afterEach(async () => {
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  server = undefined;
});

describe('createHttpApi', () => {
  it('parses a 2xx body with its contract and builds the query with URLSearchParams', async () => {
    const calls: Call[] = [];
    const api = createHttpApi({ baseUrl: BASE, fetchImpl: fakeFetch(200, JSON.stringify(prRef), calls) });
    await expect(api.resolvePr('acme/web app&x=1', 12)).resolves.toEqual(prRef);
    const url = new URL(calls[0]!.url);
    expect(url.origin).toBe(BASE);
    expect(url.pathname).toBe('/pulls/resolve');
    expect(url.searchParams.get('repo')).toBe('acme/web app&x=1');
    expect(url.searchParams.get('number')).toBe('12');
    expect(calls[0]!.init?.method).toBe('GET');
  });

  it('parses GET /runs/:id as RunResult', async () => {
    const api = createHttpApi({ baseUrl: BASE, fetchImpl: fakeFetch(200, JSON.stringify(runResult)) });
    const result = await api.getRun(RUN_ID);
    expect(result.run.status).toBe('running');
    expect(result.review).toBeNull();
  });

  it('sends a JSON body only for startReview', async () => {
    const calls: Call[] = [];
    const body = { pr_id: PR_ID, runs: [{ run_id: RUN_ID, agent_id: AGENT_ID, agent_name: 'Security' }], reviews: [] };
    const api = createHttpApi({ baseUrl: BASE, fetchImpl: fakeFetch(200, JSON.stringify(body), calls) });
    await api.startReview(PR_ID, AGENT_ID);
    expect(calls[0]!.url).toBe(`${BASE}/pulls/${PR_ID}/review`);
    expect(calls[0]!.init?.method).toBe('POST');
    expect(JSON.parse(String(calls[0]!.init?.body))).toEqual({ agentId: AGENT_ID });
    expect((calls[0]!.init?.headers as Record<string, string>)['content-type']).toBe('application/json');
  });

  it('maps the error envelope to ApiError with code, status and details', async () => {
    const envelope = { error: { code: 'pr_not_imported', message: 'PR not imported', details: { repo_id: 'r1' } } };
    const api = createHttpApi({ baseUrl: BASE, fetchImpl: fakeFetch(404, JSON.stringify(envelope)) });
    const err = await api.resolvePr('acme/web', 12).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ code: 'pr_not_imported', status: 404, details: { repo_id: 'r1' } });
  });

  it('keeps the 429 status (envelope or not)', async () => {
    const withEnvelope = createHttpApi({
      baseUrl: BASE,
      fetchImpl: fakeFetch(429, JSON.stringify({ error: { code: 'internal_error', message: 'Rate limit exceeded' } })),
    });
    await expect(withEnvelope.startReview(PR_ID, AGENT_ID)).rejects.toMatchObject({ status: 429 });
    const bare = createHttpApi({ baseUrl: BASE, fetchImpl: fakeFetch(429, 'Too Many Requests') });
    await expect(bare.startReview(PR_ID, AGENT_ID)).rejects.toMatchObject({ status: 429, code: 'rate_limited' });
  });

  it('turns malformed JSON and contract mismatches into ApiError bad_response', async () => {
    const broken = createHttpApi({ baseUrl: BASE, fetchImpl: fakeFetch(200, '{not json') });
    await expect(broken.listAgents()).rejects.toMatchObject({ code: 'bad_response' });
    const wrongShape = createHttpApi({ baseUrl: BASE, fetchImpl: fakeFetch(200, JSON.stringify({ run: {} })) });
    await expect(wrongShape.getRun(RUN_ID)).rejects.toMatchObject({ code: 'bad_response' });
  });

  it('maps a refused connection to ApiUnavailableError', async () => {
    server = createHttpServer();
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', () => r()));
    const { port } = server.address() as AddressInfo;
    await new Promise<void>((r) => server!.close(() => r()));
    server = undefined;

    const api = createHttpApi({ baseUrl: `http://127.0.0.1:${port}` });
    const err = await api.health().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiUnavailableError);
    expect((err as ApiUnavailableError).url).toBe(`http://127.0.0.1:${port}`);
  });

  it('maps a request timeout to ApiUnavailableError', async () => {
    const hanging = ((_: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      })) as typeof fetch;
    const api = createHttpApi({ baseUrl: BASE, fetchImpl: hanging, timeoutMs: 20 });
    await expect(api.listRepos()).rejects.toBeInstanceOf(ApiUnavailableError);
  });

  it('rethrows the caller abort instead of reporting the API as down', async () => {
    const hanging = ((_: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      })) as typeof fetch;
    const api = createHttpApi({ baseUrl: BASE, fetchImpl: hanging });
    const controller = new AbortController();
    const pending = api.getRun(RUN_ID, controller.signal).catch((e: unknown) => e);
    controller.abort(new Error('client cancelled'));
    const err = await pending;
    expect(err).not.toBeInstanceOf(ApiUnavailableError);
    expect((err as Error).message).toBe('client cancelled');
  });

  it('refuses non-uuid path ids without calling the API', async () => {
    const calls: Call[] = [];
    const api = createHttpApi({ baseUrl: BASE, fetchImpl: fakeFetch(200, '[]', calls) });
    await expect(api.listRuns('../agents')).rejects.toMatchObject({ code: 'invalid_id' });
    expect(calls).toHaveLength(0);
  });

  describe('getBlast', () => {
    const blastBody = {
      changed_symbols: [{ name: 'chargeCard', file: 'src/charge.ts', kind: 'function' }],
      downstream: [
        {
          symbol: 'chargeCard',
          callers: [{ name: 'checkout', file: 'src/api/checkout.ts', line: 42 }],
          endpoints_affected: ['POST /checkout'],
          crons_affected: [],
        },
      ],
      summary: '1 changed symbols, 1 callers, 1 endpoints, 0 cron affected.',
      degraded: true,
      reason: 'index_partial',
    };

    it('GETs /pulls/:id/blast and parses the body with BlastRadius', async () => {
      const calls: Call[] = [];
      const api = createHttpApi({ baseUrl: BASE, fetchImpl: fakeFetch(200, JSON.stringify(blastBody), calls) });
      await expect(api.getBlast(PR_ID)).resolves.toEqual(blastBody);
      expect(calls[0]!.url).toBe(`${BASE}/pulls/${PR_ID}/blast`);
      expect(calls[0]!.init?.method).toBe('GET');
    });

    it('accepts a body without degraded / reason (older API)', async () => {
      const { degraded: _d, reason: _r, ...legacy } = blastBody;
      const api = createHttpApi({ baseUrl: BASE, fetchImpl: fakeFetch(200, JSON.stringify(legacy)) });
      await expect(api.getBlast(PR_ID)).resolves.toEqual(legacy);
    });

    it('rejects a body that breaks the contract (unknown reason) as bad_response', async () => {
      const api = createHttpApi({
        baseUrl: BASE,
        fetchImpl: fakeFetch(200, JSON.stringify({ ...blastBody, reason: 'because' })),
      });
      await expect(api.getBlast(PR_ID)).rejects.toMatchObject({ code: 'bad_response' });
    });

    it('maps a 404 envelope to ApiError not_found', async () => {
      const api = createHttpApi({
        baseUrl: BASE,
        fetchImpl: fakeFetch(404, JSON.stringify({ error: { code: 'not_found', message: 'Pull request not found' } })),
      });
      await expect(api.getBlast(PR_ID)).rejects.toMatchObject({ code: 'not_found', status: 404 });
    });

    it('refuses a non-uuid PR id without calling the API', async () => {
      const calls: Call[] = [];
      const api = createHttpApi({ baseUrl: BASE, fetchImpl: fakeFetch(200, '{}', calls) });
      await expect(api.getBlast('../repos')).rejects.toMatchObject({ code: 'invalid_id' });
      expect(calls).toHaveLength(0);
    });
  });
});
