import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns } from './helpers/runs.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';
import { mockIntentLlm } from './helpers/intent.js';
import { createAgentRun } from '../src/modules/reviews/repository/run.repo.js';
import * as t from '../src/db/schema.js';
import { PrRef, RunResult, type Review } from '@devdigest/shared';

/**
 * The two read endpoints the MCP server (mcp/) relies on: `GET /pulls/resolve`
 * and `GET /runs/:id`. Every 2xx body is also parsed with the SAME vendor/shared
 * schemas the MCP HTTP client uses (`PrRef`, `RunResult`), so a drift between
 * the server and the MCP client fails here (contract test).
 */
const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

const DIFF = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -10,3 +10,4 @@
   port: 3000,
+  stripeKey: "sk_live_xxx",
   redisUrl: x,`;

/** One grounded finding (line 11) and one hallucinated one (line 999, dropped). */
const REVIEW_FIXTURE: Review = {
  verdict: 'request_changes',
  summary: 'Hardcoded Stripe secret introduced.',
  score: 42,
  findings: [
    {
      id: 'f-valid',
      severity: 'CRITICAL',
      category: 'security',
      title: 'Hardcoded Stripe secret key',
      file: 'src/config.ts',
      start_line: 11,
      end_line: 11,
      rationale: 'A live Stripe key is committed in source.',
      suggestion: 'Move the key to an environment variable.',
      confidence: 0.95,
      kind: 'finding',
    },
    {
      id: 'f-halluc',
      severity: 'WARNING',
      category: 'bug',
      title: 'Phantom finding on a line not in the diff',
      file: 'src/config.ts',
      start_line: 999,
      end_line: 999,
      rationale: 'This line does not exist in the diff.',
      confidence: 0.5,
      kind: 'finding',
    },
  ],
};

let repoSeq = 0;
async function setupRepoAndPr(db: PgFixture['handle']['db'], workspaceId: string) {
  const name = `mcp-api-${repoSeq++}`;
  const [repo] = await db
    .insert(t.repos)
    .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
    .returning();
  const [pr] = await db
    .insert(t.pullRequests)
    .values({
      workspaceId,
      repoId: repo!.id,
      number: 12,
      title: 'Add rate limiting',
      author: 'marisa.koch',
      branch: 'feat/rl',
      base: 'main',
      headSha: 'a1b2c3d4',
      additions: 1,
      deletions: 0,
      filesCount: 1,
      status: 'open',
    })
    .returning();
  await db.insert(t.prFiles).values({
    prId: pr!.id,
    path: 'src/config.ts',
    additions: 1,
    deletions: 0,
    patch: '@@ -10,3 +10,4 @@\n   port: 3000,\n+  stripeKey: "sk_live_xxx",\n   redisUrl: x,',
  });
  return { repo: repo!, pr: pr! };
}

d('MCP API: GET /pulls/resolve + GET /runs/:id (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  function appWith(structured: unknown) {
    return buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: DIFF }),
        github: new MockGitHubClient(),
        llm: {
          openrouter: mockIntentLlm(),
          openai: new MockLLMProvider('openai', { structured }),
        },
      },
    });
  }

  async function createAgent(app: Awaited<ReturnType<typeof appWith>>, name: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: { name, provider: 'openai', model: 'gpt-4.1', system_prompt: 'sec' },
    });
    expect(res.statusCode).toBe(201);
    return res.json() as { id: string };
  }

  it('resolve: owner/name + number → PrRef (case-insensitive repo match)', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { repo, pr } = await setupRepoAndPr(pg.handle.db, workspaceId);

    const res = await app.inject({
      method: 'GET',
      url: `/pulls/resolve?repo=${encodeURIComponent(repo.fullName.toUpperCase())}&number=12`,
    });
    expect(res.statusCode).toBe(200);
    const ref = PrRef.parse(res.json());
    expect(ref).toEqual({
      repo_id: repo.id,
      pr_id: pr.id,
      number: 12,
      title: 'Add rate limiting',
      head_sha: 'a1b2c3d4',
      status: 'open',
    });

    // The static route does not shadow PR detail.
    const detail = await app.inject({ method: 'GET', url: `/pulls/${pr.id}` });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().id).toBe(pr.id);

    await app.close();
  });

  it('resolve: unknown repo → 404 repo_not_found with details.repo', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const res = await app.inject({ method: 'GET', url: '/pulls/resolve?repo=nobody/nothing&number=1' });
    expect(res.statusCode).toBe(404);
    const body = res.json();
    expect(body.error.code).toBe('repo_not_found');
    expect(body.error.details).toEqual({ repo: 'nobody/nothing' });
    await app.close();
  });

  it('resolve: repo added but PR not imported → 404 pr_not_imported with details.repo_id', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { repo } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const res = await app.inject({
      method: 'GET',
      url: `/pulls/resolve?repo=${encodeURIComponent(repo.fullName)}&number=9999`,
    });
    expect(res.statusCode).toBe(404);
    const body = res.json();
    expect(body.error.code).toBe('pr_not_imported');
    expect(body.error.details.repo_id).toBe(repo.id);
    await app.close();
  });

  it('GET /runs/:id: running → review null; done → review with grounded findings', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = await createAgent(app, 'MCP Sec');

    // A run row still in `running` state (the executor has not finished it).
    const liveId = await createAgentRun(pg.handle.db, {
      workspaceId,
      agentId: agent.id,
      prId: pr.id,
      provider: 'openai',
      model: 'gpt-4.1',
    });
    const live = await app.inject({ method: 'GET', url: `/runs/${liveId}` });
    expect(live.statusCode).toBe(200);
    const liveBody = RunResult.parse(live.json());
    expect(liveBody.run.status).toBe('running');
    expect(liveBody.run.agent_name).toBe('MCP Sec');
    expect(liveBody.review).toBeNull();

    // A real review run through the executor (MockLLM).
    const started = await app.inject({
      method: 'POST',
      url: `/pulls/${pr.id}/review`,
      payload: { agentId: agent.id },
    });
    expect(started.statusCode).toBe(200);
    const runId = started.json().runs[0].run_id as string;
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });

    const done = await app.inject({ method: 'GET', url: `/runs/${runId}` });
    expect(done.statusCode).toBe(200);
    const result = RunResult.parse(done.json());
    expect(result.run.run_id).toBe(runId);
    expect(result.run.status).toBe('done');
    expect(result.run.blockers).toBe(1);
    expect(result.review).not.toBeNull();
    expect(result.review!.run_id).toBe(runId);
    expect(result.review!.agent_name).toBe('MCP Sec');
    expect(result.review!.verdict).toBe('request_changes');
    // grounding kept only the line-11 finding
    expect(result.review!.findings).toHaveLength(1);
    expect(result.review!.findings[0]).toMatchObject({
      severity: 'CRITICAL',
      file: 'src/config.ts',
      start_line: 11,
    });

    await app.close();
  });

  it('GET /runs/:id: failed run → status failed, error set, review null', async () => {
    const app = await appWith({ not: 'a review' });
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = await createAgent(app, 'MCP Broken');

    const started = await app.inject({
      method: 'POST',
      url: `/pulls/${pr.id}/review`,
      payload: { agentId: agent.id },
    });
    const runId = started.json().runs[0].run_id as string;
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });

    const res = await app.inject({ method: 'GET', url: `/runs/${runId}` });
    expect(res.statusCode).toBe(200);
    const result = RunResult.parse(res.json());
    expect(result.run.status).toBe('failed');
    expect(result.run.error).toBeTruthy();
    expect(result.review).toBeNull();

    await app.close();
  });

  it('GET /runs/:id: a run of another workspace → 404 not_found (no cross-workspace read)', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'mcp-api other ws' }).returning();
    const { pr: foreignPr } = await setupRepoAndPr(pg.handle.db, other!.id);
    const foreignRunId = await createAgentRun(pg.handle.db, {
      workspaceId: other!.id,
      agentId: null,
      prId: foreignPr.id,
      provider: 'openai',
      model: 'gpt-4.1',
    });
    // Control: a run of the request's own workspace is readable through the same app.
    const { pr: ownPr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const ownRunId = await createAgentRun(pg.handle.db, {
      workspaceId,
      agentId: null,
      prId: ownPr.id,
      provider: 'openai',
      model: 'gpt-4.1',
    });

    const own = await app.inject({ method: 'GET', url: `/runs/${ownRunId}` });
    expect(own.statusCode).toBe(200);
    expect(RunResult.parse(own.json()).run.run_id).toBe(ownRunId);

    const foreign = await app.inject({ method: 'GET', url: `/runs/${foreignRunId}` });
    expect(foreign.statusCode).toBe(404);
    expect(foreign.json().error.code).toBe('not_found');
    expect(foreign.body).not.toContain(foreignRunId);

    await app.close();
  });

  it('GET /runs/:id: unknown uuid → 404 not_found', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const res = await app.inject({ method: 'GET', url: `/runs/${randomUUID()}` });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('not_found');
    await app.close();
  });
});
