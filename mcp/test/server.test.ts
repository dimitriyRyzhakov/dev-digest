import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, ApiUnavailableError } from '../src/domain/errors.js';
import { INSTRUCTIONS, createServer } from '../src/server.js';
import {
  AGENT_ID,
  FakeApi,
  PR_ID,
  REPO_ID,
  RUN_ID,
  agent,
  blast,
  connect,
  convention,
  doneResult,
  finding,
  prRef,
  runSummary,
  runningResult,
  testConfig,
  textOf,
} from './support.js';

const OTHER_RUN = '0e0e0e0e-0000-4000-8000-000000000005';
const OTHER_AGENT = '0f0f0f0f-0000-4000-8000-000000000006';

async function call(api: FakeApi, name: string, args: Record<string, unknown>) {
  const client = await connect(api);
  const result = await client.callTool({ name, arguments: args });
  return { result, text: textOf(result), isError: result.isError === true };
}

const runArgs = { repo: 'acme/web', pr: 12, agent: 'Security' };

describe('tool catalog', () => {
  it('lists exactly the 5 tools with titles and annotations, get_blast_radius included by default', async () => {
    const client = await connect(new FakeApi());
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      'get_blast_radius',
      'get_conventions',
      'get_findings',
      'list_agents',
      'run_agent_on_pr',
    ]);
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    expect(byName.list_agents?.title).toBe('List DevDigest reviewer agents');
    expect(byName.run_agent_on_pr?.title).toBe('Review a pull request with a DevDigest agent');
    expect(byName.get_findings?.title).toBe('Get findings of a finished DevDigest review');
    expect(byName.get_conventions?.title).toBe('Get repository conventions from DevDigest');
    expect(byName.get_blast_radius?.title).toBe('Get pull request blast radius from DevDigest');
    expect(byName.run_agent_on_pr?.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    });
    for (const name of ['list_agents', 'get_findings', 'get_conventions', 'get_blast_radius']) {
      expect(byName[name]?.annotations).toEqual({ readOnlyHint: true, idempotentHint: true, openWorldHint: false });
    }
  });

  it('mentions get_blast_radius in the instructions', async () => {
    const client = await connect(new FakeApi());
    expect(client.getInstructions()).toContain('get_blast_radius');
  });

  it('sends the server instructions (≤ 500 chars)', async () => {
    const client = await connect(new FakeApi());
    expect(client.getInstructions()).toBe(INSTRUCTIONS);
    expect(INSTRUCTIONS.length).toBeLessThanOrEqual(500);
  });
});

describe('list_agents', () => {
  it('lists enabled agents without system prompts', async () => {
    const api = new FakeApi();
    api.agents = [agent(), agent({ id: 'x2', name: 'Perf', enabled: false })];
    const { text, isError } = await call(api, 'list_agents', {});
    expect(isError).toBe(false);
    expect(text).toContain(`- Security (id ${AGENT_ID}, openrouter/deepseek/v4)`);
    expect(text).not.toContain('Perf');
    expect(text).not.toContain('SECRET SYSTEM PROMPT');
    const all = await call(api, 'list_agents', { include_disabled: true });
    expect(all.text).toContain('Perf (id x2, openrouter/deepseek/v4) — disabled');
  });

  it('no agents → non-error hint to create one', async () => {
    const api = new FakeApi();
    api.agents = [];
    const { text, isError } = await call(api, 'list_agents', {});
    expect(isError).toBe(false);
    expect(text).toContain('No agents configured. Create one in DevDigest → Agents');
  });

  it('API down → isError with the start command', async () => {
    const api = new FakeApi();
    api.listAgents = async () => {
      throw new ApiUnavailableError('http://127.0.0.1:3001');
    };
    const { text, isError } = await call(api, 'list_agents', {});
    expect(isError).toBe(true);
    expect(text).toContain('DevDigest API is not reachable at http://127.0.0.1:3001. Start it with ./scripts/dev.sh');
  });
});

describe('run_agent_on_pr', () => {
  it('starts a run, waits until done and returns verdict, gate and findings', async () => {
    const api = new FakeApi();
    api.runResults = [runningResult(), runningResult(), doneResult()];
    const client = await connect(api);
    const progress: number[] = [];
    const result = await client.callTool({ name: 'run_agent_on_pr', arguments: runArgs }, undefined, {
      onprogress: (p) => progress.push(p.progress),
    });
    const text = textOf(result);
    expect(result.isError).toBeFalsy();
    expect(text).toContain('## Review of acme/web#12 by Security — verdict: request_changes · score 42/100');
    expect(text).toContain('gate: BLOCKS (1 blocker, policy critical)');
    expect(text).toContain('- [CRITICAL] src/config.ts:11 — Hardcoded Stripe secret key');
    expect(text).toContain('<untrusted source="devdigest-findings">');
    expect(api.calls).toContain(`startReview ${PR_ID} ${AGENT_ID}`);
    expect(progress).toEqual([1, 2]);
  });

  it('joins an in-flight run of the same agent instead of starting a paid one', async () => {
    const api = new FakeApi();
    api.active = [{ run_id: RUN_ID, agent_id: AGENT_ID, agent_name: 'Security', ran_at: null }];
    const { text, isError } = await call(api, 'run_agent_on_pr', runArgs);
    expect(isError).toBe(false);
    expect(text).toContain('no new run was started');
    expect(api.calls.some((c) => c.startsWith('startReview'))).toBe(false);
  });

  it('imports a PR that is not imported yet (poll once, resolve again)', async () => {
    const api = new FakeApi();
    let first = true;
    api.resolveImpl = async () => {
      if (first) {
        first = false;
        throw new ApiError('pr_not_imported', 404, 'PR not imported', { repo_id: REPO_ID });
      }
      return prRef;
    };
    const { isError } = await call(api, 'run_agent_on_pr', runArgs);
    expect(isError).toBe(false);
    expect(api.calls.filter((c) => c.startsWith('resolvePr'))).toHaveLength(2);
    expect(api.calls).toContain(`pollRepo ${REPO_ID}`);
  });

  it('PR still missing after the poll → not found on GitHub', async () => {
    const api = new FakeApi();
    api.resolveImpl = async () => {
      throw new ApiError('pr_not_imported', 404, 'PR not imported', { repo_id: REPO_ID });
    };
    const { text, isError } = await call(api, 'run_agent_on_pr', runArgs);
    expect(isError).toBe(true);
    expect(text).toContain('PR #12 was not found on GitHub for acme/web');
    expect(text).toContain('set a GitHub token in DevDigest Settings');
  });

  it('poll fails (GitHub not connected) → not found on GitHub with the reason', async () => {
    const api = new FakeApi();
    api.resolveImpl = async () => {
      throw new ApiError('pr_not_imported', 404, 'PR not imported', { repo_id: REPO_ID });
    };
    api.pollImpl = async () => {
      throw new ApiError('github_auth', 401, 'Bad credentials');
    };
    const { text, isError } = await call(api, 'run_agent_on_pr', runArgs);
    expect(isError).toBe(true);
    expect(text).toContain(
      'or GitHub is not connected. Reason:\n<untrusted source="devdigest-api-error">\nBad credentials\n</untrusted>',
    );
  });

  it('repo not added → points to the UI', async () => {
    const api = new FakeApi();
    api.resolveImpl = async () => {
      throw new ApiError('repo_not_found', 404, 'Repo not found', { repo: 'acme/web' });
    };
    const { text, isError } = await call(api, 'run_agent_on_pr', runArgs);
    expect(isError).toBe(true);
    expect(text).toContain('Repository acme/web is not added to DevDigest. Add it in the DevDigest UI');
  });

  it.each([
    ['bad repo', { ...runArgs, repo: 'not a repo' }, 'repo must be "owner/name"'],
    ['bad pr', { ...runArgs, pr: -3 }, 'pr must be a positive PR number.'],
    ['unknown agent', { ...runArgs, agent: 'Nope' }, 'Agent "Nope" not found. Call list_agents'],
  ])('%s → catalog message with next step', async (_label, args, expected) => {
    const { text, isError } = await call(new FakeApi(), 'run_agent_on_pr', args);
    expect(isError).toBe(true);
    expect(text).toContain(expected);
  });

  it('ambiguous agent name → asks for the id', async () => {
    const api = new FakeApi();
    api.agents = [agent({ id: 'id-a' }), agent({ id: 'id-b' })];
    const { text, isError } = await call(api, 'run_agent_on_pr', runArgs);
    expect(isError).toBe(true);
    expect(text).toContain('matches several agents (ids id-a, id-b). Pass the id.');
  });

  it('disabled agent → rejected with a hint', async () => {
    const api = new FakeApi();
    api.agents = [agent({ enabled: false })];
    const { text, isError } = await call(api, 'run_agent_on_pr', runArgs);
    expect(isError).toBe(true);
    expect(text).toContain('Agent "Security" is disabled. Enable it in DevDigest → Agents');
  });

  it('HTTP 429 → rate-limit message', async () => {
    const api = new FakeApi();
    api.startImpl = async () => {
      throw new ApiError('internal_error', 429, 'Rate limit exceeded');
    };
    const { text, isError } = await call(api, 'run_agent_on_pr', runArgs);
    expect(isError).toBe(true);
    expect(text).toContain('Review rate limit reached (10 runs per minute)');
  });

  it('run failed → error with the run error and the settings hint', async () => {
    const api = new FakeApi();
    api.runResults = [{ run: runSummary({ status: 'failed', error: 'missing OPENROUTER_API_KEY' }), review: null }];
    const { text, isError } = await call(api, 'run_agent_on_pr', runArgs);
    expect(isError).toBe(true);
    expect(text).toContain(
      `Review run ${RUN_ID} failed. Run error:\n<untrusted source="devdigest-run-error">\nmissing OPENROUTER_API_KEY\n</untrusted>`,
    );
    expect(text).toContain('then retry run_agent_on_pr');
  });

  it('run cancelled → start a new one', async () => {
    const api = new FakeApi();
    api.runResults = [{ run: runSummary({ status: 'cancelled' }), review: null }];
    const { text, isError } = await call(api, 'run_agent_on_pr', runArgs);
    expect(isError).toBe(true);
    expect(text).toContain(`Review run ${RUN_ID} was cancelled. Start a new one with run_agent_on_pr.`);
  });

  it('wait budget spent → non-error with run_id and the get_findings hint; the run is not cancelled', async () => {
    const api = new FakeApi();
    api.runResults = [runningResult()];
    const { result, text, isError } = await call(api, 'run_agent_on_pr', runArgs);
    expect(isError).toBe(false);
    expect(result.structuredContent).toBeUndefined();
    expect(text).toContain(`Review run ${RUN_ID} is still running after 10 s`);
    expect(text).toContain(`Call get_findings with repo, pr and run_id="${RUN_ID}"`);
  });

  it('other API error → code, message and the logs hint', async () => {
    const api = new FakeApi();
    api.startImpl = async () => {
      throw new ApiError('internal_error', 500, 'boom');
    };
    const { text, isError } = await call(api, 'run_agent_on_pr', runArgs);
    expect(isError).toBe(true);
    expect(text).toContain(
      'DevDigest API error internal_error:\n<untrusted source="devdigest-api-error">\nboom\n</untrusted>\nCheck the API terminal logs.',
    );
  });

  it('two concurrent calls for the same PR + agent start exactly one run', async () => {
    const api = new FakeApi();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const start = api.startImpl;
    api.startImpl = async (...a) => {
      await gate;
      return start(...a);
    };
    const client = await connect(api);
    const first = client.callTool({ name: 'run_agent_on_pr', arguments: runArgs });
    const second = client.callTool({ name: 'run_agent_on_pr', arguments: runArgs });
    // Hold the start until both calls have resolved the PR (activeRuns stays empty).
    await vi.waitFor(() => expect(api.calls.filter((c) => c.startsWith('resolvePr'))).toHaveLength(2));
    release();
    const texts = (await Promise.all([first, second])).map(textOf);
    expect(api.calls.filter((c) => c.startsWith('startReview'))).toHaveLength(1);
    for (const t of texts) expect(t).toContain('## Review of acme/web#12 by Security');
    expect(texts.filter((t) => t.includes('no new run was started'))).toHaveLength(1);
  });

  it('a later call after the shared start settled checks active runs again', async () => {
    const api = new FakeApi();
    const client = await connect(api);
    await client.callTool({ name: 'run_agent_on_pr', arguments: runArgs });
    await client.callTool({ name: 'run_agent_on_pr', arguments: runArgs });
    expect(api.calls.filter((c) => c.startsWith('activeRuns'))).toHaveLength(2);
  });

  it('an in-flight run of a DIFFERENT agent is not joined', async () => {
    const api = new FakeApi();
    api.agents = [agent(), agent({ id: OTHER_AGENT, name: 'Perf' })];
    api.active = [{ run_id: OTHER_RUN, agent_id: OTHER_AGENT, agent_name: 'Perf', ran_at: null }];
    const { text, isError } = await call(api, 'run_agent_on_pr', runArgs);
    expect(isError).toBe(false);
    expect(api.calls).toContain(`startReview ${PR_ID} ${AGENT_ID}`);
    expect(api.calls).not.toContain(`getRun ${OTHER_RUN}`);
    expect(text).not.toContain('no new run was started');
  });

  it('client cancel mid-wait → returns the run_id, never cancels the run', async () => {
    const api = new FakeApi();
    api.runResults = [runningResult()];
    const ac = new AbortController();
    let captured: Promise<unknown> | undefined;
    const original = McpServer.prototype.registerTool;
    const spy = vi.spyOn(McpServer.prototype, 'registerTool').mockImplementation(function (
      this: McpServer,
      name: string,
      config: unknown,
      cb: (...a: unknown[]) => unknown,
    ) {
      const wrapped =
        name === 'run_agent_on_pr'
          ? (...a: unknown[]) => {
              const p = Promise.resolve(cb(...a));
              captured = p;
              return p;
            }
          : cb;
      return (original as (...a: unknown[]) => never).call(this, name, config, wrapped);
    } as never);
    let t = 0;
    const clock = {
      now: () => t,
      // First sleep = the client cancels; resolve only once the server-side signal aborts.
      sleep: (ms: number, signal?: AbortSignal) =>
        new Promise<void>((resolve) => {
          t += ms;
          if (signal?.aborted) return resolve();
          signal?.addEventListener('abort', () => resolve(), { once: true });
          ac.abort();
        }),
    };
    try {
      const server = createServer({ api, config: testConfig(), clock });
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      const client = new Client({ name: 'test-client', version: '0.0.0' });
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      await expect(
        client.callTool({ name: 'run_agent_on_pr', arguments: runArgs }, undefined, { signal: ac.signal }),
      ).rejects.toThrow();
      expect(captured).toBeDefined();
      const result = (await captured) as { isError?: boolean };
      expect(result.isError).toBeFalsy();
      const text = textOf(result);
      expect(text).toContain(RUN_ID);
      expect(text).toContain('get_findings');
      expect(api.calls.some((c) => /cancel/i.test(c))).toBe(false);
      expect(api.calls.filter((c) => c.startsWith('startReview'))).toHaveLength(1);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('get_findings', () => {
  it('returns the latest done run without starting one', async () => {
    const api = new FakeApi();
    api.runs = [runSummary({ run_id: OTHER_RUN, status: 'failed' }), runSummary()];
    const { result, text, isError } = await call(api, 'get_findings', { repo: 'acme/web', pr: 12 });
    expect(isError).toBe(false);
    expect(text).toContain('[CRITICAL] src/config.ts:11');
    expect(result.structuredContent).toBeUndefined(); // text only unless DEVDIGEST_MCP_STRUCTURED is on
    expect(api.calls).toContain(`getRun ${RUN_ID}`);
    expect(api.calls.some((c) => c.startsWith('startReview') || c.startsWith('pollRepo'))).toBe(false);
  });

  it('with DEVDIGEST_MCP_STRUCTURED also returns the run as structuredContent', async () => {
    const api = new FakeApi();
    api.runs = [runSummary()];
    const client = await connect(api, testConfig({ structured: true }));
    const result = await client.callTool({ name: 'get_findings', arguments: { repo: 'acme/web', pr: 12 } });
    expect(textOf(result)).toContain('[CRITICAL] src/config.ts:11');
    expect(result.structuredContent).toMatchObject({
      run_id: RUN_ID,
      findings: [expect.objectContaining({ severity: 'CRITICAL', file: 'src/config.ts', line: 11 })],
    });
  });

  it('applies the detailed default limit of 10', async () => {
    const api = new FakeApi();
    api.runResults = [
      doneResult(Array.from({ length: 15 }, (_, i) => finding({ id: `f${i}`, severity: 'WARNING', start_line: i + 1 }))),
    ];
    const { text } = await call(api, 'get_findings', { repo: 'acme/web', pr: 12, response_format: 'detailed' });
    expect(text).toContain('showing 10');
    expect(text).toContain('Why:');
  });

  it('agent filter matching a disabled agent reads that agent\'s run only', async () => {
    const api = new FakeApi();
    api.agents = [agent({ enabled: false }), agent({ id: OTHER_AGENT, name: 'Perf' })];
    // Newest first: the other agent's done run would win without the filter.
    api.runs = [runSummary({ run_id: OTHER_RUN, agent_id: OTHER_AGENT, agent_name: 'Perf' }), runSummary()];
    const { isError } = await call(api, 'get_findings', { repo: 'acme/web', pr: 12, agent: 'Security' });
    expect(isError).toBe(false);
    expect(api.calls.filter((c) => c.startsWith('getRun'))).toEqual([`getRun ${RUN_ID}`]);
  });

  it('PR not imported → call run_agent_on_pr (read tools never sync)', async () => {
    const api = new FakeApi();
    api.resolveImpl = async () => {
      throw new ApiError('pr_not_imported', 404, 'PR not imported', { repo_id: REPO_ID });
    };
    const { text, isError } = await call(api, 'get_findings', { repo: 'acme/web', pr: 12 });
    expect(isError).toBe(true);
    expect(text).toContain('PR #12 of acme/web is not imported yet. Call run_agent_on_pr to import and review it.');
    expect(api.calls.some((c) => c.startsWith('pollRepo'))).toBe(false);
  });

  it('no finished run → non-error hint to start one', async () => {
    const api = new FakeApi();
    api.runs = [runSummary({ status: 'failed' })];
    const { text, isError } = await call(api, 'get_findings', { repo: 'acme/web', pr: 12, agent: 'Security' });
    expect(isError).toBe(false);
    expect(text).toContain('No finished review for acme/web#12 by Security. Call run_agent_on_pr to start one.');
  });

  it('only a running run → non-error retry hint', async () => {
    const api = new FakeApi();
    api.runs = [runSummary({ status: 'running' })];
    const { text, isError } = await call(api, 'get_findings', { repo: 'acme/web', pr: 12 });
    expect(isError).toBe(false);
    expect(text).toContain(`Run ${RUN_ID} is still running. Retry get_findings in about 30 s.`);
  });

  it('run_id still running → non-error retry hint', async () => {
    const api = new FakeApi();
    api.runResults = [runningResult()];
    const { text, isError } = await call(api, 'get_findings', { repo: 'acme/web', pr: 12, run_id: RUN_ID });
    expect(isError).toBe(false);
    expect(text).toContain('is still running');
  });

  it('run_id of another PR → error pointing to the latest review', async () => {
    const { text, isError } = await call(new FakeApi(), 'get_findings', { repo: 'acme/web', pr: 12, run_id: OTHER_RUN });
    expect(isError).toBe(true);
    expect(text).toContain(`Run ${OTHER_RUN} belongs to a different PR. Omit run_id to get the latest review of acme/web#12.`);
  });

  it('bad run_id → uuid hint', async () => {
    const { text, isError } = await call(new FakeApi(), 'get_findings', { repo: 'acme/web', pr: 12, run_id: 'abc' });
    expect(isError).toBe(true);
    expect(text).toContain('run_id must be the uuid returned by run_agent_on_pr.');
  });
});

describe('get_conventions', () => {
  it('lists accepted conventions with evidence', async () => {
    const api = new FakeApi();
    api.conventions = [convention(), convention({ id: 'c2', rule: 'Pending rule', status: 'pending', accepted: false })];
    const { text, isError } = await call(api, 'get_conventions', { repo: 'ACME/web' });
    expect(isError).toBe(false);
    expect(text).toContain('- [logging] Use the logger, never console.log. — src/log.ts:3-5');
    expect(text).not.toContain('Pending rule');
    expect(api.calls).toContain(`listConventions ${REPO_ID}`);
  });

  it('none accepted → non-error hint', async () => {
    const api = new FakeApi();
    api.conventions = [convention({ status: 'pending', accepted: false })];
    const { text, isError } = await call(api, 'get_conventions', { repo: 'acme/web' });
    expect(isError).toBe(false);
    expect(text).toContain('No accepted conventions for acme/web');
    expect(text).toContain('include_pending=true');
  });

  it('repo not added → points to the UI', async () => {
    const { text, isError } = await call(new FakeApi(), 'get_conventions', { repo: 'acme/other' });
    expect(isError).toBe(true);
    expect(text).toContain('Repository acme/other is not added to DevDigest');
  });
});

describe('get_blast_radius', () => {
  const blastArgs = { repo: 'acme/web', pr: 12 };

  it('resolves the PR, reads GET /pulls/:id/blast once and lists symbols, callers, endpoints and crons', async () => {
    const api = new FakeApi();
    const { text, isError } = await call(api, 'get_blast_radius', blastArgs);
    expect(isError).toBe(false);
    expect(api.calls).toEqual(['resolvePr acme/web 12', `getBlast ${PR_ID}`]);
    expect(text).toContain('## Blast radius of acme/web#12 — 2 changed symbols · 2 callers · 1 endpoints · 1 crons');
    expect(text).toContain('Summary: 2 changed symbols, 2 callers, 1 endpoints, 1 cron affected.');
    expect(text).toContain('<untrusted source="devdigest-blast">');
    expect(text).toContain('- chargeCard — 2 callers');
    expect(text).toContain('  - src/api/checkout.ts:42 (checkoutHandler)');
    expect(text).toContain('  - src/jobs/retry.ts:7 (retryJob)');
    expect(text).toContain('  - endpoints: POST /checkout');
    expect(text).toContain('  - crons: retry-payments');
    expect(text).toContain('No callers found for: formatAmount');
    expect(text).not.toContain('Degraded');
  });

  it('degraded index → note with the reason and a resync step, data still listed', async () => {
    const api = new FakeApi();
    api.blastImpl = async () => blast({ degraded: true, reason: 'index_partial' });
    const { text, isError } = await call(api, 'get_blast_radius', blastArgs);
    expect(isError).toBe(false);
    expect(text).toContain('Degraded (index_partial): the repo index is partial, so some callers may be missing.');
    expect(text).toContain('Resync the repo index in DevDigest');
    expect(text).toContain('  - src/api/checkout.ts:42 (checkoutHandler)');
  });

  it('no callers → non-error text naming the changed symbols', async () => {
    const api = new FakeApi();
    api.blastImpl = async () =>
      blast({ downstream: [], summary: '2 changed symbols, no downstream callers found.' });
    const { text, isError } = await call(api, 'get_blast_radius', blastArgs);
    expect(isError).toBe(false);
    expect(text).toContain('0 callers · 0 endpoints · 0 crons');
    expect(text).toContain('No downstream callers found for the changed symbols.');
    expect(text).toContain('No callers found for: chargeCard, formatAmount');
  });

  it('PR not imported → isError "not found in DevDigest" without calling the blast endpoint', async () => {
    const api = new FakeApi();
    api.resolveImpl = async () => {
      throw new ApiError('pr_not_imported', 404, 'PR not imported', { repo_id: REPO_ID });
    };
    const { text, isError } = await call(api, 'get_blast_radius', { repo: 'acme/web', pr: 99 });
    expect(isError).toBe(true);
    expect(text).toBe(
      'PR #99 of acme/web was not found in DevDigest — import it in DevDigest or check the number.',
    );
    expect(api.calls.some((c) => c.startsWith('getBlast'))).toBe(false);
  });

  it('blast endpoint 404 → the same "not found" message', async () => {
    const api = new FakeApi();
    api.blastImpl = async () => {
      throw new ApiError('not_found', 404, 'Pull request not found');
    };
    const { text, isError } = await call(api, 'get_blast_radius', blastArgs);
    expect(isError).toBe(true);
    expect(text).toContain('PR #12 of acme/web was not found in DevDigest');
  });

  it('repo not added → repo catalog message', async () => {
    const api = new FakeApi();
    api.resolveImpl = async () => {
      throw new ApiError('repo_not_found', 404, 'Repo not found');
    };
    const { text, isError } = await call(api, 'get_blast_radius', blastArgs);
    expect(isError).toBe(true);
    expect(text).toContain('Repository acme/web is not added to DevDigest');
  });

  it('API down → isError with the start command', async () => {
    const api = new FakeApi();
    api.blastImpl = async () => {
      throw new ApiUnavailableError('http://127.0.0.1:3001');
    };
    const { text, isError } = await call(api, 'get_blast_radius', blastArgs);
    expect(isError).toBe(true);
    expect(text).toContain('DevDigest API is not reachable at http://127.0.0.1:3001');
  });

  it.each([
    [{ repo: 'acme', pr: 12 }, 'repo must be "owner/name"'],
    [{ repo: 'acme/web', pr: 0 }, 'pr must be a positive PR number.'],
    [{ repo: 'acme/web', pr: 1.5 }, 'pr must be a positive PR number.'],
  ])('bad args %j → isError with the fix, no API call', async (args, expected) => {
    const api = new FakeApi();
    const { text, isError } = await call(api, 'get_blast_radius', args);
    expect(isError).toBe(true);
    expect(text).toContain(expected);
    expect(api.calls).toEqual([]);
  });
});
