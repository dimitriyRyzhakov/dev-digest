import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { eq } from 'drizzle-orm';
import {
  MultiAgentRun,
  MultiAgentRunResponse,
  type AgentEstimate,
  type Review,
  type StructuredRequest,
  type StructuredResult,
  type UnifiedDiff,
} from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns } from './helpers/runs.js';
import { mockIntentLlm } from './helpers/intent.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import {
  MockAuthProvider,
  MockEmbedder,
  MockGitClient,
  MockGitHubClient,
  MockLLMProvider,
} from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

const REVIEW: Review = {
  verdict: 'request_changes',
  summary: 'Hardcoded secret.',
  score: 42,
  findings: [
    {
      id: 'f1',
      severity: 'CRITICAL',
      category: 'security',
      title: 'Hardcoded Stripe secret key',
      file: 'src/config.ts',
      start_line: 11,
      end_line: 11,
      rationale: 'A live key is committed.',
      confidence: 0.95,
      kind: 'finding',
    },
  ],
};

const BROKEN_MODEL = 'broken-model';

/** Counts review calls in flight; holds them until `openAt` calls wait or `open()` is called. */
class GatedLlm extends MockLLMProvider {
  inFlight = 0;
  maxInFlight = 0;
  private release!: () => void;
  private gate = new Promise<void>((resolve) => (this.release = resolve));

  constructor(private openAt: number) {
    super('openai', { structured: REVIEW });
  }

  open(): void {
    this.release();
  }

  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.inFlight++;
    this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
    if (this.inFlight >= this.openAt) this.open();
    try {
      await this.gate;
      // Give an overlapping call the time to show up in `maxInFlight`.
      await new Promise((r) => setTimeout(r, 20));
      if (req.model === BROKEN_MODEL) throw new Error('model exploded');
      return await super.completeStructured(req);
    } finally {
      this.inFlight--;
    }
  }
}

class CountingGit extends MockGitClient {
  diffs = 0;
  override async diff(): Promise<UnifiedDiff> {
    this.diffs++;
    return super.diff();
  }
}

d('Multi-agent review (Testcontainers pg)', () => {
  let pg: PgFixture;
  const cleanups: (() => Promise<unknown>)[] = [];

  beforeAll(async () => {
    pg = await startPg();
  });
  afterEach(async () => {
    for (const fn of cleanups.splice(0).reverse()) await fn();
  });
  afterAll(async () => {
    await pg?.stop();
  });

  /** Every test gets its own workspace, so agents of other tests never interfere. */
  async function setup(openAt = 1) {
    const { db } = pg.handle;
    const [ws] = await db.insert(t.workspaces).values({ name: 'multi-agent test' }).returning();
    const workspaceId = ws!.id;
    const llm = new GatedLlm(openAt);
    const intentLlm = mockIntentLlm();
    const git = new CountingGit();
    const app = await buildApp({
      config: config(),
      db,
      overrides: {
        auth: new MockAuthProvider(undefined, { id: workspaceId, name: 'multi-agent test' }),
        embedder: new MockEmbedder(),
        git,
        github: new MockGitHubClient(),
        llm: { openrouter: intentLlm, openai: llm },
      },
    });
    cleanups.push(() => app.close());

    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'api', fullName: 'acme/api' })
      .returning();

    let number = 1;
    const createPr = async () => {
      const [pr] = await db
        .insert(t.pullRequests)
        .values({
          workspaceId,
          repoId: repo!.id,
          number: number++,
          title: 'Add rate limiting',
          author: 'marisa.koch',
          branch: 'feat/rl',
          base: 'main',
          headSha: 'a1b2c3d4',
          additions: 1,
          deletions: 0,
          filesCount: 1,
          status: 'needs_review',
          body: 'Add rate limiting.',
        })
        .returning();
      return pr!.id;
    };
    const createAgent = async (name: string, model = 'gpt-4.1') => {
      const [agent] = await db
        .insert(t.agents)
        .values({ workspaceId, name, provider: 'openai', model, systemPrompt: 'review' })
        .returning();
      return agent!.id;
    };
    const start = (prId: string, agentIds: string[]) =>
      app.inject({
        method: 'POST',
        url: `/pulls/${prId}/multi-agent-run`,
        payload: { agent_ids: agentIds },
      });
    const read = (prId: string, run?: string) =>
      app.inject({ method: 'GET', url: `/pulls/${prId}/multi-agent${run ? `?run=${run}` : ''}` });
    const rowCounts = async () => ({
      multi: (await db.select().from(t.multiAgentRuns).where(eq(t.multiAgentRuns.workspaceId, workspaceId))).length,
      runs: (await db.select().from(t.agentRuns).where(eq(t.agentRuns.workspaceId, workspaceId))).length,
    });
    return { db, app, workspaceId, llm, intentLlm, git, createPr, createAgent, start, read, rowCounts };
  }

  it('starts 3 agents at once with one diff load and one intent call', async () => {
    const s = await setup(3); // the gate opens only when 3 review calls wait together
    const prId = await s.createPr();
    const ids = [await s.createAgent('C'), await s.createAgent('A'), await s.createAgent('B')];

    const res = await s.start(prId, ids);
    expect(res.statusCode).toBe(200);
    const runs = await waitForPrRuns(s.db, prId, { expected: 3, timeoutMs: 4000 });
    expect(runs.map((r) => r.status)).toEqual(['done', 'done', 'done']);
    expect(s.llm.maxInFlight).toBe(3);
    expect(s.git.diffs).toBe(1);
    expect(s.intentLlm.calls.filter((c) => c.method === 'completeStructured')).toHaveLength(1);

    const callsBeforeRead = s.llm.calls.length + s.intentLlm.calls.length;
    const { run } = MultiAgentRunResponse.parse((await s.read(prId)).json());
    expect(run!.columns.map((c) => c.agent_name)).toEqual(['A', 'B', 'C']);
    expect(run!.columns.every((c) => c.findings.length === 1 && c.summary === REVIEW.summary)).toBe(true);
    expect(run!.total_duration_ms).toBe(Math.max(...run!.columns.map((c) => c.duration_ms!)));
    expect(run!.total_cost_usd).toBeCloseTo(run!.columns.reduce((sum, c) => sum + c.cost_usd!, 0), 10);
    // The same finding from 3 agents is one group.
    expect(run!.conflicts).toHaveLength(1);
    expect(run!.conflicts[0]!.takes.map((take) => take.verdict)).toEqual(['CRITICAL', 'CRITICAL', 'CRITICAL']);
    expect(s.llm.calls.length + s.intentLlm.calls.length).toBe(callsBeforeRead);
  });

  it('answers while the agents still run, with one linked run per distinct agent', async () => {
    const s = await setup(Infinity);
    const prId = await s.createPr();
    const a = await s.createAgent('A');
    const b = await s.createAgent('B');

    const res = await s.start(prId, [a, b, a, a.toUpperCase(), b, a]);
    expect(res.statusCode).toBe(200);
    const run = MultiAgentRun.parse(res.json());
    expect(run.columns.map((c) => [c.agent_id, c.status])).toEqual([
      [a, 'running'],
      [b, 'running'],
    ]);
    expect(run).toMatchObject({ pr_id: prId, agent_count: 2, total_duration_ms: 0, total_cost_usd: null });
    expect(await s.rowCounts()).toEqual({ multi: 1, runs: 2 });
    const linked = await s.db.select().from(t.agentRuns).where(eq(t.agentRuns.multiAgentRunId, run.id));
    expect(linked.map((r) => r.id).sort()).toEqual(run.columns.map((c) => c.run_id).sort());

    s.llm.open();
    await waitForPrRuns(s.db, prId, { expected: 2 });
  });

  it('rejects 0 or 6 agents and invalid ids, and creates nothing', async () => {
    const s = await setup();
    const prId = await s.createPr();
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) ids.push(await s.createAgent(`Agent ${i}`));

    for (const agentIds of [[], ids, ['not-a-uuid']]) {
      const res = await s.start(prId, agentIds);
      expect(res.statusCode).toBeGreaterThanOrEqual(400);
      expect(res.statusCode).toBeLessThan(500);
    }
    expect((await s.read(prId, 'not-a-uuid')).statusCode).toBe(422);
    expect(await s.rowCounts()).toEqual({ multi: 0, runs: 0 });
  });

  it('hides PRs, agents and multi-runs of another workspace', async () => {
    const mine = await setup();
    const other = await setup();
    const myPr = await mine.createPr();
    const myAgent = await mine.createAgent('Mine');
    const otherPr = await other.createPr();
    const otherAgent = await other.createAgent('Other');
    const otherRun = (await other.start(otherPr, [otherAgent])).json();
    await waitForPrRuns(other.db, otherPr, { expected: 1 });

    expect((await mine.start(otherPr, [myAgent])).statusCode).toBe(404);
    expect((await mine.start(myPr, [myAgent, otherAgent])).statusCode).toBe(404);
    expect((await mine.read(otherPr)).statusCode).toBe(404);
    expect((await mine.read(otherPr, otherRun.id)).statusCode).toBe(404);
    expect((await mine.read(myPr, otherRun.id)).statusCode).toBe(404);
    expect(await mine.rowCounts()).toEqual({ multi: 0, runs: 0 });
    expect(await other.rowCounts()).toEqual({ multi: 1, runs: 1 });

    const estimates = (await mine.app.inject({ method: 'GET', url: '/agents/run-estimates' })).json();
    expect(estimates.map((e: AgentEstimate) => e.agent_id)).toEqual([myAgent]);
  });

  it('reads the named or the latest multi-run, null when there is none', async () => {
    const s = await setup();
    const prId = await s.createPr();
    const agent = await s.createAgent('A');
    expect((await s.read(prId)).json()).toEqual({ run: null });

    const first = (await s.start(prId, [agent])).json();
    const second = (await s.start(prId, [agent])).json();
    await waitForPrRuns(s.db, prId, { expected: 2 });

    expect((await s.read(prId)).json().run.id).toBe(second.id);
    expect((await s.read(prId, first.id)).json().run.id).toBe(first.id);

    // Same start time: the higher id is the latest, on every read.
    const ranAt = new Date('2026-06-01T10:00:00Z');
    await s.db.update(t.multiAgentRuns).set({ ranAt }).where(eq(t.multiAgentRuns.prId, prId));
    expect((await s.read(prId)).json().run.id).toBe([first.id, second.id].sort()[1]);

    // A run of another PR in the same workspace is not found under this one.
    const otherPr = await s.createPr();
    expect((await s.read(otherPr, first.id)).statusCode).toBe(404);
  });

  it('keeps the other agents when one fails, and the column of a deleted agent', async () => {
    const s = await setup();
    const prId = await s.createPr();
    const ok = await s.createAgent('Ok');
    const broken = await s.createAgent('Broken', BROKEN_MODEL);
    const gone = await s.createAgent('Gone');
    await s.start(prId, [ok, broken, gone]);
    await waitForPrRuns(s.db, prId, { expected: 3 });
    await s.app.inject({ method: 'DELETE', url: `/agents/${gone}` });

    const { run } = MultiAgentRunResponse.parse((await s.read(prId)).json());
    expect(run!.columns.map((c) => [c.agent_id, c.agent_name, c.status, c.findings.length])).toEqual([
      [broken, 'Broken', 'failed', 0],
      [ok, 'Ok', 'done', 1],
      [null, null, 'done', 1],
    ]);
    expect(run!.columns[0]!.error).toContain('model exploded');
    expect(run!.conflicts[0]!.takes.map((take) => take.verdict)).toEqual(['failed', 'CRITICAL', 'CRITICAL']);
  });

  it('POST /pulls/:id/review {all:true} still runs one agent after another', async () => {
    const s = await setup();
    const prId = await s.createPr();
    for (const name of ['A', 'B', 'C']) await s.createAgent(name);

    const res = await s.app.inject({ method: 'POST', url: `/pulls/${prId}/review`, payload: { all: true } });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(Object.keys(body).sort()).toEqual(['pr_id', 'reviews', 'runs']);
    expect(Object.keys(body.runs[0]).sort()).toEqual(['agent_id', 'agent_name', 'run_id']);
    expect(body.runs).toHaveLength(3);
    const runs = await waitForPrRuns(s.db, prId, { expected: 3 });
    expect(runs.every((r) => r.status === 'done' && r.multiAgentRunId === null)).toBe(true);
    expect(s.llm.maxInFlight).toBe(1);
    expect((await s.read(prId)).json()).toEqual({ run: null });
  });

  it('GET /agents is ordered by name and stays so after an edit', async () => {
    const s = await setup();
    const c = await s.createAgent('Charlie');
    const a = await s.createAgent('Alpha');
    const b = await s.createAgent('Bravo');
    const list = async () =>
      (await s.app.inject({ method: 'GET', url: '/agents' })).json().map((x: { id: string }) => x.id);
    expect(await list()).toEqual([a, b, c]);
    await s.app.inject({ method: 'PUT', url: `/agents/${a}`, payload: { description: 'edited' } });
    expect(await list()).toEqual([a, b, c]);
  });

  it('estimates average the 10 latest successful runs on the current model', async () => {
    const s = await setup();
    const prs = [await s.createPr(), await s.createPr()];
    const agent = await s.createAgent('Known');
    const fresh = await s.createAgent('Fresh');
    const base = { workspaceId: s.workspaceId, agentId: agent, provider: 'openai', model: 'gpt-4.1' };
    const at = (minute: number) => new Date(Date.UTC(2026, 5, 1, 10, minute));
    await s.db.insert(t.agentRuns).values([
      // The oldest of 11 successful runs → outside the window.
      { ...base, prId: prs[0], status: 'done', ranAt: at(0), durationMs: 1_000_000, costUsd: 100 },
      // 10 latest, over both PRs: durations 1000…10000; 2 of them have no known cost.
      ...Array.from({ length: 10 }, (_, i) => ({
        ...base,
        prId: prs[i % 2],
        status: 'done',
        ranAt: at(i + 1),
        durationMs: (i + 1) * 1000,
        costUsd: i < 2 ? null : 0.5,
      })),
      // Newer, but failed or on another model / provider → ignored.
      { ...base, prId: prs[0], status: 'failed', ranAt: at(30), durationMs: 9_999_999, costUsd: 9 },
      { ...base, prId: prs[0], model: 'other', status: 'done', ranAt: at(31), durationMs: 9_999_999, costUsd: 9 },
      { ...base, prId: prs[0], provider: 'anthropic', status: 'done', ranAt: at(32), durationMs: 9_999_999, costUsd: 9 },
    ]);

    const res = await s.app.inject({ method: 'GET', url: '/agents/run-estimates' });
    expect(res.statusCode).toBe(200);
    const estimates: AgentEstimate[] = res.json();
    expect(estimates).toHaveLength(2);
    expect(estimates.find((e) => e.agent_id === agent)).toEqual({
      agent_id: agent,
      runs: 10,
      avg_duration_ms: 5500,
      avg_cost_usd: 0.5,
    });
    expect(estimates.find((e) => e.agent_id === fresh)).toEqual({
      agent_id: fresh,
      runs: 0,
      avg_duration_ms: null,
      avg_cost_usd: null,
    });
  });
});
