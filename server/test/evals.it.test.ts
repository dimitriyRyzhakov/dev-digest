import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import type { Review } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

const FILE = 'src/config.ts';
const DIFF = `diff --git a/${FILE} b/${FILE}
--- a/${FILE}
+++ b/${FILE}
@@ -10,3 +10,4 @@
   port: 3000,
+  stripeKey: "sk_live_xxx",
   redisUrl: x,`;

/** One finding on added line 11 so grounding keeps it. */
const REVIEW: Review = {
  verdict: 'request_changes',
  summary: 'Hardcoded secret.',
  score: 50,
  findings: [
    {
      id: 'f1',
      severity: 'CRITICAL',
      category: 'security',
      title: 'Hardcoded Stripe secret key',
      file: FILE,
      start_line: 11,
      end_line: 11,
      rationale: 'A live key is committed.',
      confidence: 0.9,
      kind: 'finding',
    },
  ],
};

const EXPECT_FIND = {
  kind: 'must_find' as const,
  file: FILE,
  start_line: 11,
  end_line: 11,
  title: 'Hardcoded secret',
};

function caseInput(name: string, extra: Record<string, unknown> = {}) {
  return { name, input_diff: DIFF, expectations: [EXPECT_FIND], ...extra };
}

d('eval pipeline (Testcontainers pg)', () => {
  let pg: PgFixture;
  let db: PgFixture['handle']['db'];
  let workspaceId: string;

  const buildTestApp = () =>
    buildApp({
      config: config(),
      db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: DIFF }),
        llm: { openai: new MockLLMProvider('openai', { structured: REVIEW }) },
      },
    });

  async function newAgent(app: Awaited<ReturnType<typeof buildTestApp>>, name: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: { name, provider: 'openai', model: 'gpt-4.1', system_prompt: 'review' },
    });
    expect(res.statusCode).toBe(201);
    return res.json() as { id: string; version: number };
  }

  async function waitTerminal(app: Awaited<ReturnType<typeof buildTestApp>>, runId: string) {
    const deadline = Date.now() + 20_000;
    for (;;) {
      const res = await app.inject({ method: 'GET', url: `/eval-runs/${runId}` });
      const body = res.json();
      if (!['queued', 'running'].includes(body.run.status)) return body;
      if (Date.now() > deadline) throw new Error(`run ${runId} did not finish: ${body.run.status}`);
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  async function counts() {
    const one = async (table: string) =>
      Number(((await db.execute(sql.raw(`select count(*)::int as n from ${table}`))) as unknown as Array<{ n: number }>)[0]!.n);
    return {
      reviews: await one('reviews'),
      findings: await one('findings'),
      agent_runs: await one('agent_runs'),
      run_traces: await one('run_traces'),
      memory: await one('memory'),
    };
  }

  beforeAll(async () => {
    pg = await startPg();
    db = pg.handle.db;
    await seed(db);
    const [ws] = await db.select().from(t.workspaces);
    workspaceId = ws!.id;
  }, 120_000);
  afterAll(async () => {
    await pg?.stop();
  });

  it('seed is idempotent: 9 cases for Security Reviewer, re-seed adds none (AC-39)', async () => {
    const [agent] = await db.select().from(t.agents).where(eq(t.agents.name, 'Security Reviewer'));
    const countCases = async () =>
      (await db.select().from(t.evalCases).where(eq(t.evalCases.agentId, agent!.id)));
    const first = await countCases();
    expect(first).toHaveLength(9);
    const kinds = first.flatMap((c) => (c.expectations as Array<{ kind: string }>).map((e) => e.kind));
    expect(kinds.filter((k) => k === 'must_not_flag').length).toBeGreaterThanOrEqual(2);
    expect(first.filter((c) => (c.expectations as Array<{ kind: string }>).some((e) => e.kind === 'must_find')).length).toBeGreaterThanOrEqual(4);

    await seed(db);
    expect(await countCases()).toHaveLength(9);

    const app = await buildTestApp();
    const list = await app.inject({ method: 'GET', url: `/agents/${agent!.id}/eval-cases` });
    expect(list.statusCode).toBe(200);
    expect(list.json().cases).toHaveLength(9);
    await app.close();
  });

  it('case CRUD bumps dataset_version 1,2,3 without touching agents.version (AC-12, AC-42)', async () => {
    const app = await buildTestApp();
    const agent = await newAgent(app, 'CRUD agent');

    const empty = await app.inject({ method: 'GET', url: `/agents/${agent.id}/eval-cases` });
    expect(empty.statusCode).toBe(200);
    expect(empty.json()).toMatchObject({ dataset_version: 0, cases: [] });

    const created = await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/eval-cases`,
      payload: caseInput('c1'),
    });
    expect(created.statusCode).toBe(201);
    const c1 = created.json();
    expect((await app.inject({ method: 'GET', url: `/agents/${agent.id}/eval-cases` })).json().dataset_version).toBe(1);

    const got = await app.inject({ method: 'GET', url: `/eval-cases/${c1.id}?agent_id=${agent.id}` });
    expect(got.statusCode).toBe(200);
    expect(got.json().name).toBe('c1');

    const upd = await app.inject({
      method: 'PUT',
      url: `/eval-cases/${c1.id}?agent_id=${agent.id}`,
      payload: caseInput('c1-renamed'),
    });
    expect(upd.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: `/agents/${agent.id}/eval-cases` })).json().dataset_version).toBe(2);

    const del = await app.inject({ method: 'DELETE', url: `/eval-cases/${c1.id}?agent_id=${agent.id}` });
    expect(del.statusCode).toBe(200);
    expect(del.json().dataset_version).toBe(3);

    // agents.version untouched by case CRUD
    const [row] = await db.select().from(t.agents).where(eq(t.agents.id, agent.id));
    expect(row!.version).toBe(agent.version);

    // invalid case -> 4xx (expectation outside the diff)
    const bad = await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/eval-cases`,
      payload: caseInput('bad', { expectations: [{ ...EXPECT_FIND, file: 'nope.ts' }] }),
    });
    expect(bad.statusCode).toBeGreaterThanOrEqual(400);
    expect(bad.statusCode).toBeLessThan(500);
    await app.close();
  });

  it('foreign-workspace case id -> 404', async () => {
    const app = await buildTestApp();
    const [otherWs] = await db.insert(t.workspaces).values({ name: 'other' }).returning();
    const [otherAgent] = await db
      .insert(t.agents)
      .values({ workspaceId: otherWs!.id, name: 'foreign', provider: 'openai', model: 'gpt-4.1', systemPrompt: 'x' })
      .returning();
    const [foreignCase] = await db
      .insert(t.evalCases)
      .values({
        workspaceId: otherWs!.id,
        ownerKind: 'agent',
        ownerId: otherAgent!.id,
        agentId: otherAgent!.id,
        name: 'foreign case',
        inputDiff: DIFF,
        expectations: [EXPECT_FIND],
      })
      .returning();

    const res = await app.inject({
      method: 'GET',
      url: `/eval-cases/${foreignCase!.id}?agent_id=${otherAgent!.id}`,
    });
    expect(res.statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/agents/${otherAgent!.id}/eval-cases` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: `/agents/${otherAgent!.id}/eval-runs` })).statusCode).toBe(404);
    expect(workspaceId).not.toBe(otherWs!.id);
    await app.close();
  });

  it('draft from accepted/dismissed finding; untriaged 422; duplicate -> 409 with existing_case_id; draft alone saves nothing (AC-3, AC-7)', async () => {
    const app = await buildTestApp();
    const agent = await newAgent(app, 'Draft agent');

    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'draft-repo', fullName: 'acme/draft-repo' })
      .returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo!.id,
        number: 7,
        title: 'Add key',
        author: 'a',
        branch: 'f',
        base: 'main',
        headSha: 'abc',
        additions: 1,
        deletions: 0,
        filesCount: 1,
        status: 'needs_review',
        body: 'body',
      })
      .returning();
    await db.insert(t.prFiles).values({
      prId: pr!.id,
      path: FILE,
      additions: 1,
      deletions: 0,
      patch: '@@ -10,3 +10,4 @@\n   port: 3000,\n+  stripeKey: "sk_live_xxx",\n   redisUrl: x,',
    });
    const [review] = await db
      .insert(t.reviews)
      .values({ workspaceId, prId: pr!.id, agentId: agent.id, kind: 'review', verdict: 'comment', score: 80 })
      .returning();
    const mkFinding = async (extra: Partial<typeof t.findings.$inferInsert>) =>
      (
        await db
          .insert(t.findings)
          .values({
            reviewId: review!.id,
            file: FILE,
            startLine: 11,
            endLine: 11,
            severity: 'CRITICAL',
            category: 'security',
            title: 'Hardcoded secret',
            rationale: 'r',
            confidence: 0.9,
            ...extra,
          })
          .returning()
      )[0]!;
    const accepted = await mkFinding({ acceptedAt: new Date() });
    const dismissed = await mkFinding({ dismissedAt: new Date() });
    const untriaged = await mkFinding({});

    const before = (await app.inject({ method: 'GET', url: `/agents/${agent.id}/eval-cases` })).json();

    const draftA = await app.inject({ method: 'GET', url: `/findings/${accepted.id}/eval-draft?agent_id=${agent.id}` });
    expect(draftA.statusCode).toBe(200);
    const bodyA = draftA.json();
    expect(bodyA.source_finding_id).toBe(accepted.id);
    expect(bodyA.expectations[0].kind).toBe('must_find');
    expect(bodyA.input_diff).toContain('stripeKey');

    const draftD = await app.inject({ method: 'GET', url: `/findings/${dismissed.id}/eval-draft?agent_id=${agent.id}` });
    expect(draftD.statusCode).toBe(200);
    expect(draftD.json().expectations[0].kind).toBe('must_not_flag');

    const draftU = await app.inject({ method: 'GET', url: `/findings/${untriaged.id}/eval-draft?agent_id=${agent.id}` });
    expect(draftU.statusCode).toBe(422);

    // no save -> unchanged
    const after = (await app.inject({ method: 'GET', url: `/agents/${agent.id}/eval-cases` })).json();
    expect(after.cases).toHaveLength(before.cases.length);
    expect(after.dataset_version).toBe(before.dataset_version);

    // save once, then duplicate -> 409 existing_case_id
    const save = await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/eval-cases`,
      payload: {
        name: bodyA.name,
        input_diff: bodyA.input_diff,
        input_meta: bodyA.input_meta,
        expectations: bodyA.expectations,
        source_finding_id: accepted.id,
      },
    });
    expect(save.statusCode).toBe(201);
    const dup = await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/eval-cases`,
      payload: {
        name: 'again',
        input_diff: bodyA.input_diff,
        expectations: bodyA.expectations,
        source_finding_id: accepted.id,
      },
    });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.details.existing_case_id).toBe(save.json().id);
    await app.close();
  });

  it('run lifecycle: empty set 4xx, record + snapshot, frozen on edit, no review-side writes, newest first (AC-14/15/17/23/33)', async () => {
    const app = await buildTestApp();
    const agent = await newAgent(app, 'Run agent');

    // AC-17: empty set
    const empty = await app.inject({ method: 'POST', url: `/agents/${agent.id}/eval-runs` });
    expect(empty.statusCode).toBeGreaterThanOrEqual(400);
    expect(empty.statusCode).toBeLessThan(500);

    const ids: string[] = [];
    for (const n of ['case-a', 'case-b']) {
      const r = await app.inject({ method: 'POST', url: `/agents/${agent.id}/eval-cases`, payload: caseInput(n) });
      expect(r.statusCode).toBe(201);
      ids.push(r.json().id);
    }

    const base = await counts();
    const [evalRunsBefore] = await db.select({ n: sql<number>`count(*)::int` }).from(t.evalRuns);

    const start = await app.inject({ method: 'POST', url: `/agents/${agent.id}/eval-runs` });
    expect(start.statusCode).toBe(202);
    const run = start.json();
    expect(run.dataset_version).toBe(2);
    expect(run.config_version).toBe(agent.version);
    expect(run.config_snapshot).toMatchObject({ provider: 'openai', model: 'gpt-4.1', system_prompt: 'review' });

    // edit a case right after start: must not affect this run (frozen snapshot)
    const edit = await app.inject({
      method: 'PUT',
      url: `/eval-cases/${ids[0]}?agent_id=${agent.id}`,
      payload: caseInput('case-a-EDITED'),
    });
    expect(edit.statusCode).toBe(200);

    const done = await waitTerminal(app, run.id);
    expect(['completed', 'completed_with_errors']).toContain(done.run.status);
    expect(done.run.dataset_version).toBe(2);
    expect(done.run.progress).toEqual({ done: 2, total: 2 });
    expect(done.results.map((r: { case_name: string }) => r.case_name).sort()).toEqual(['case-a', 'case-b']);
    const [stored] = await db.select().from(t.evalRuns).where(eq(t.evalRuns.id, run.id));
    expect(JSON.stringify(stored!.casesSnapshot)).not.toContain('EDITED');

    // rows landed in eval tables; no review-side writes (AC-23)
    const rows = await db.select().from(t.evalRunResults).where(eq(t.evalRunResults.runId, run.id));
    expect(rows).toHaveLength(2);
    const [evalRunsAfter] = await db.select({ n: sql<number>`count(*)::int` }).from(t.evalRuns);
    expect(evalRunsAfter!.n).toBe(evalRunsBefore!.n + 1);
    expect(await counts()).toEqual(base);

    // a second run -> newest first (AC-33)
    const second = await app.inject({ method: 'POST', url: `/agents/${agent.id}/eval-runs` });
    expect(second.statusCode).toBe(202);
    await waitTerminal(app, second.json().id);
    const list = await app.inject({ method: 'GET', url: `/agents/${agent.id}/eval-runs` });
    expect(list.statusCode).toBe(200);
    expect(list.json().map((r: { id: string }) => r.id)).toEqual([second.json().id, run.id]);

    expect((await app.inject({ method: 'GET', url: '/eval/dashboard' })).statusCode).toBe(200);
    await app.close();
  });

  it('second start while a run is active -> 409 with active_run_id (AC-18)', async () => {
    const app = await buildTestApp();
    const agent = await newAgent(app, 'Active agent');
    const r = await app.inject({ method: 'POST', url: `/agents/${agent.id}/eval-cases`, payload: caseInput('only') });
    expect(r.statusCode).toBe(201);

    // seed a queued run directly so the conflict is deterministic (no race with the mock runner)
    const [active] = await db
      .insert(t.evalRuns)
      .values({
        workspaceId,
        agentId: agent.id,
        status: 'queued',
        datasetVersion: 1,
        configVersion: 1,
        configSnapshot: {},
        engineSnapshot: {},
        casesSnapshot: [],
      })
      .returning();

    const res = await app.inject({ method: 'POST', url: `/agents/${agent.id}/eval-runs` });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.details.active_run_id).toBe(active!.id);

    await db.update(t.evalRuns).set({ status: 'failed' }).where(eq(t.evalRuns.id, active!.id));
    await app.close();
  });

  it('boot reaper marks a seeded running row failed/interrupted (AC-22)', async () => {
    const setup = await buildTestApp();
    const agent = await newAgent(setup, 'Reaper agent');
    await setup.close();

    const [stale] = await db
      .insert(t.evalRuns)
      .values({
        workspaceId,
        agentId: agent.id,
        status: 'running',
        datasetVersion: 1,
        configVersion: 1,
        configSnapshot: {},
        engineSnapshot: {},
        casesSnapshot: [],
      })
      .returning();

    const app = await buildTestApp(); // reaper runs on boot
    const [row] = await db.select().from(t.evalRuns).where(eq(t.evalRuns.id, stale!.id));
    expect(row!.status).toBe('failed');
    expect(row!.failureReason).toMatch(/interrupted/i);
    await app.close();
  });
});
