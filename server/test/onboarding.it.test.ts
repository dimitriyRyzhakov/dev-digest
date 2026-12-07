import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import type { OnboardingGenerateResult, OnboardingTourState, StructuredRequest } from '@devdigest/shared';

/**
 * M5 onboarding tour over real Postgres: generate → job → GET (AC-1, AC-4,
 * AC-7, AC-8), SC-2 (no unverified path / command survives, `.env` never
 * read or sent), old-shape row → "no tour yet" (AC-10), repo delete →
 * tour gone (AC-11).
 */

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

const SHA = 'd'.repeat(40);
const SECRET = 'sk_live_never_send_me';

const BLOBS: Record<string, string> = {
  'README.md': '# Demo service\n',
  'package.json': JSON.stringify({ scripts: { dev: 'tsx src/server.ts', test: 'vitest' }, dependencies: { fastify: '5' } }),
  'pnpm-lock.yaml': 'lockfileVersion: 9\n',
  '.env': `STRIPE_KEY=${SECRET}\n`,
  '.env.example': 'STRIPE_KEY=\n',
  'src/server.ts': 'import { app } from "./app";\napp.listen();\n',
  'src/app.ts': 'export const app = {};\n',
  'src/routes/health.ts': 'export const health = () => "ok";\n',
};

/** A draft with one valid item per section plus injected / invented ones. */
const DRAFT = {
  architecture: {
    prose: 'Requests enter at `src/server.ts`; secrets live in `.env` and `src/ghost.ts`.',
    paths: ['src/server.ts', 'src/ghost.ts'],
    diagram: { mermaid: 'flowchart LR\nweb["Client"]:::entry --> api["API"]:::layer', text_alternative: 'Client calls the API.' },
  },
  critical_paths: [
    { path: 'src/app.ts', reason: 'builds the app' },
    { path: 'src/ghost.ts', reason: 'invented' },
  ],
  run_locally: [
    { command: 'pnpm install', comment: null },
    { command: 'cp .env.example .env', comment: 'configure' },
    { command: 'pnpm dev', comment: null },
    { command: 'cat .env', comment: null },
    { command: 'pnpm run deploy', comment: null },
  ],
  reading_path: [
    { path: 'src/server.ts', why: 'entry' },
    { path: '.env', why: 'secrets' },
  ],
  first_tasks: [
    { title: 'Add a readiness probe', path: 'src/routes/ready.ts', complexity: 'low' },
    { title: 'Nowhere', path: 'lib/missing/x.ts', complexity: 'low' },
    { title: 'Odd', path: 'src/app.ts', complexity: 'trivial' },
  ],
};

let seq = 0;

d('M5 onboarding tour (Testcontainers pg)', () => {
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

  async function appWith(llm: MockLLMProvider) {
    const git = new MockGitClient({ blobs: BLOBS });
    const app = await buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git,
        github: new MockGitHubClient(),
        llm: { openai: llm, anthropic: llm, openrouter: llm },
      },
    });
    return { app, git };
  }

  async function indexedRepo() {
    const db = pg.handle.db;
    const name = `tour-${seq++}`;
    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}`, clonePath: `/clones/acme/${name}` })
      .returning();
    const repoId = repo!.id;
    await db.insert(t.repoIndexState).values({
      repoId,
      lastIndexedSha: SHA,
      indexerVersion: 1,
      status: 'full',
      filesIndexed: 3,
      filesSkipped: 0,
    });
    await db.insert(t.fileRank).values([
      { repoId, filePath: 'src/app.ts', pagerank: 0.5, hotness: 0, rank: 0.5, percentile: 99 },
      { repoId, filePath: 'src/server.ts', pagerank: 0.3, hotness: 0, rank: 0.3, percentile: 80 },
      { repoId, filePath: 'src/routes/health.ts', pagerank: 0.2, hotness: 0, rank: 0.2, percentile: 50 },
    ]);
    await db.insert(t.fileEdges).values([
      { repoId, fromFile: 'src/server.ts', toFile: 'src/app.ts' },
      { repoId, fromFile: 'src/app.ts', toFile: 'src/routes/health.ts' },
    ]);
    await db.insert(t.fileFacts).values({ repoId, filePath: 'src/routes/health.ts', endpoints: ['GET /health'], crons: [] });
    return repoId;
  }

  it('generates a grounded tour in the background and serves it (AC-1, AC-4, AC-8, SC-2)', async () => {
    const llm = new MockLLMProvider('openai', { structured: DRAFT });
    const { app, git } = await appWith(llm);
    const repoId = await indexedRepo();

    const empty = await app.inject({ method: 'GET', url: `/repos/${repoId}/onboarding` });
    expect(empty.statusCode).toBe(200);
    expect(empty.json<OnboardingTourState>().tour).toBeNull(); // AC-7

    const res = await app.inject({ method: 'POST', url: `/repos/${repoId}/onboarding/generate` });
    expect(res.statusCode).toBe(202);
    expect(res.json<OnboardingGenerateResult>().state).toBe('accepted');
    await app.container.jobs.onIdle();

    const calls = llm.calls.filter((c) => c.method === 'completeStructured');
    expect(calls).toHaveLength(1);
    const sent = JSON.stringify((calls[0]!.req as StructuredRequest<unknown>).messages);
    expect(sent).not.toContain(SECRET);
    expect(git.blobReads.map((r) => r.path)).not.toContain('.env');

    const state = (await app.inject({ method: 'GET', url: `/repos/${repoId}/onboarding` })).json<OnboardingTourState>();
    expect(state.index).toMatchObject({ indexed: true, status: 'full', commit_sha: SHA, files_indexed: 3 });
    expect(state.generation).toMatchObject({ running: false, last_error: null });
    const tour = state.tour!;
    expect(tour).toMatchObject({ status: 'complete', commit_sha: SHA, model: 'deepseek/deepseek-v4-flash', files_indexed: 3 });
    expect(typeof tour.cost_usd === 'number' || tour.cost_usd === null).toBe(true);

    // SC-2: every shown path exists in the fixture, every command is backed.
    const files = new Set(Object.keys(BLOBS).filter((p) => p !== '.env'));
    const s = tour.sections;
    for (const p of [...s.critical_paths.items.map((i) => i.path), ...s.reading_path.items.map((i) => i.path)]) {
      expect(files.has(p), p).toBe(true);
    }
    expect(s.critical_paths.items.map((i) => i.path)).toEqual(['src/app.ts']);
    expect(s.reading_path.items.map((i) => i.path)).toEqual(['src/server.ts']);
    expect(s.run_locally.items.map((i) => i.command)).toEqual(['pnpm install', 'cp .env.example .env', 'pnpm dev']);
    expect(s.first_tasks.items.map((i) => i.path)).toEqual(['src/routes/ready.ts']);
    expect(s.architecture.prose).not.toContain('`.env`');
    expect(s.architecture.prose).not.toContain('`src/ghost.ts`');
    expect(s.architecture.diagram).not.toBeNull();
    // 2 prose spans + 1 arch path + 1 CP + 2 commands + 1 reading + 2 tasks
    expect(tour.dropped_count).toBe(9);
    await app.close();
  });

  const postGenerate = (app: Awaited<ReturnType<typeof appWith>>['app'], repoId: string) =>
    app.inject({ method: 'POST', url: `/repos/${repoId}/onboarding/generate` });
  const getState = async (app: Awaited<ReturnType<typeof appWith>>['app'], repoId: string) =>
    (await app.inject({ method: 'GET', url: `/repos/${repoId}/onboarding` })).json<OnboardingTourState>();
  const structuredCalls = (llm: MockLLMProvider) => llm.calls.filter((c) => c.method === 'completeStructured');

  it('a repo with no index state answers 200 not_indexed and enqueues nothing (AC-3)', async () => {
    const llm = new MockLLMProvider('openai', { structured: DRAFT });
    const { app } = await appWith(llm);
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: `bare-${seq++}`, fullName: `acme/bare-${seq}`, clonePath: '/clones/bare' })
      .returning();
    const res = await postGenerate(app, repo!.id);
    expect(res.statusCode).toBe(200);
    expect(res.json<OnboardingGenerateResult>()).toEqual({ state: 'not_indexed', job_id: null });
    await app.container.jobs.onIdle();
    expect(structuredCalls(llm)).toHaveLength(0);
    expect((await getState(app, repo!.id)).index).toMatchObject({ indexed: false, commit_sha: null });
    await app.close();
  });

  it('an unknown repo is a 404 for both routes', async () => {
    const { app } = await appWith(new MockLLMProvider('openai', { structured: DRAFT }));
    const id = '00000000-0000-4000-8000-0000000000ee';
    expect((await app.inject({ method: 'GET', url: `/repos/${id}/onboarding` })).statusCode).toBe(404);
    expect((await postGenerate(app, id)).statusCode).toBe(404);
    await app.close();
  });

  it('an active job answers running without a second job or model call; a stale job does not block (AC-2)', async () => {
    const llm = new MockLLMProvider('openai', { structured: DRAFT });
    const { app } = await appWith(llm);
    const repoId = await indexedRepo();
    const [job] = await pg.handle.db
      .insert(t.jobs)
      .values({ workspaceId, kind: 'onboarding-generate', payload: { workspaceId, repoId }, status: 'running' })
      .returning();

    const running = await postGenerate(app, repoId);
    expect(running.statusCode).toBe(202);
    expect(running.json<OnboardingGenerateResult>()).toEqual({ state: 'running', job_id: job!.id });
    expect((await getState(app, repoId)).generation).toMatchObject({ running: true, job_id: job!.id });
    expect(structuredCalls(llm)).toHaveLength(0);

    await pg.handle.db
      .update(t.jobs)
      .set({ scheduledAt: new Date(Date.now() - 11 * 60_000) })
      .where(eq(t.jobs.id, job!.id));
    const fresh = await postGenerate(app, repoId);
    expect(fresh.json<OnboardingGenerateResult>().state).toBe('accepted');
    await app.container.jobs.onIdle();
    await pg.handle.db.delete(t.jobs).where(eq(t.jobs.id, job!.id));
    await app.close();
  });

  it('model failure with a tour keeps it and records the reason; success replaces it in one row (AC-4, AC-5, AC-9)', async () => {
    const good = await appWith(new MockLLMProvider('openai', { structured: DRAFT }));
    const repoId = await indexedRepo();
    await postGenerate(good.app, repoId);
    await good.app.container.jobs.onIdle();
    const first = (await getState(good.app, repoId)).tour!;
    await good.app.close();

    const bad = await appWith(new MockLLMProvider('openai', { structured: { not: 'a tour' } }));
    await postGenerate(bad.app, repoId);
    await bad.app.container.jobs.onIdle();
    const afterFail = await getState(bad.app, repoId);
    expect(afterFail.tour).toEqual(first);
    expect(afterFail.generation.last_error).toMatch(/^model call failed: /);
    expect(afterFail.generation.last_error_at).not.toBeNull();

    // Index moves on: the client can compare the two commits (AC-9).
    const NEW_SHA = 'e'.repeat(40);
    await pg.handle.db.update(t.repoIndexState).set({ lastIndexedSha: NEW_SHA }).where(eq(t.repoIndexState.repoId, repoId));
    const moved = await getState(bad.app, repoId);
    expect(moved.index.commit_sha).toBe(NEW_SHA);
    expect(moved.tour!.commit_sha).toBe(SHA);
    await bad.app.close();

    const other = await appWith(
      new MockLLMProvider('openai', {
        structured: { ...DRAFT, critical_paths: [{ path: 'src/server.ts', reason: 'changed' }] },
      }),
    );
    await postGenerate(other.app, repoId);
    await other.app.container.jobs.onIdle();
    const replaced = await getState(other.app, repoId);
    expect(replaced.tour!.sections.critical_paths.items).toEqual([{ path: 'src/server.ts', reason: 'changed' }]);
    expect(replaced.tour!.commit_sha).toBe(NEW_SHA);
    expect(replaced.generation.last_error).toBeNull();
    const rows = await pg.handle.db.select().from(t.onboarding).where(eq(t.onboarding.repoId, repoId));
    expect(rows).toHaveLength(1);
    await other.app.close();
  });

  it('model failure without a tour stores a skeleton with the reason (AC-6); failed index makes no model call (AC-29)', async () => {
    const llm = new MockLLMProvider('openai', { structured: { not: 'a tour' } });
    const { app } = await appWith(llm);
    const repoId = await indexedRepo();
    await postGenerate(app, repoId);
    await app.container.jobs.onIdle();
    const tour = (await getState(app, repoId)).tour!;
    expect(tour.status).toBe('skeleton');
    expect(tour.reason).toMatch(/^model call failed: /);
    expect(tour.sections.first_tasks.empty_reason).toBe('model_required');

    const failedRepo = await indexedRepo();
    await pg.handle.db
      .update(t.repoIndexState)
      .set({ status: 'failed', stats: { reason: 'graph crashed' } })
      .where(eq(t.repoIndexState.repoId, failedRepo));
    const before = structuredCalls(llm).length;
    await postGenerate(app, failedRepo);
    await app.container.jobs.onIdle();
    expect(structuredCalls(llm)).toHaveLength(before);
    const skeleton = (await getState(app, failedRepo)).tour!;
    expect(skeleton.status).toBe('skeleton');
    expect(skeleton.reason).toContain('graph crashed');
    await app.close();
  });

  it('a repo deleted while the job runs leaves no tour and no crash (EC-21)', async () => {
    const llm = new MockLLMProvider('openai', { structured: DRAFT });
    const repoId = await indexedRepo();
    const real = llm.completeStructured.bind(llm);
    llm.completeStructured = (async (req: unknown) => {
      await pg.handle.db.delete(t.repos).where(eq(t.repos.id, repoId));
      return real(req as never);
    }) as MockLLMProvider['completeStructured'];
    const { app } = await appWith(llm);
    expect((await postGenerate(app, repoId)).statusCode).toBe(202);
    await app.container.jobs.onIdle();
    const rows = await pg.handle.db.select().from(t.onboarding).where(eq(t.onboarding.repoId, repoId));
    expect(rows).toEqual([]);
    await app.close();
  });

  it('answers 429 and enqueues nothing once the per-route limit is exceeded (AC-58)', async () => {
    // The global rate-limit plugin is off under NODE_ENV=test → build with a non-test env.
    const llm = new MockLLMProvider('openai', { structured: DRAFT });
    const app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'development' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ blobs: BLOBS }),
        github: new MockGitHubClient(),
        llm: { openai: llm, anthropic: llm, openrouter: llm },
      },
    });
    const repos = [await indexedRepo(), await indexedRepo(), await indexedRepo(), await indexedRepo()];
    const codes: number[] = [];
    for (const id of repos) codes.push((await postGenerate(app, id)).statusCode);
    expect(codes).toEqual([202, 202, 202, 429]);
    await app.container.jobs.onIdle();
    expect(structuredCalls(llm)).toHaveLength(3);
    expect((await getState(app, repos[3]!)).tour).toBeNull();
    await app.close();
  });

  it('an old-shape row reads as "no tour yet" (AC-10); deleting the repo deletes the tour (AC-11)', async () => {
    const { app } = await appWith(new MockLLMProvider('openai', { structured: DRAFT }));
    const repoId = await indexedRepo();
    await pg.handle.db.insert(t.onboarding).values({
      repoId,
      json: { sections: [{ kind: 'overview', title: 'T', body: 'b', links: [] }] },
    });
    const state = (await app.inject({ method: 'GET', url: `/repos/${repoId}/onboarding` })).json<OnboardingTourState>();
    expect(state.tour).toBeNull();

    await pg.handle.db.delete(t.repos).where(eq(t.repos.id, repoId));
    const rows = await pg.handle.db.select().from(t.onboarding).where(eq(t.onboarding.repoId, repoId));
    expect(rows).toEqual([]);
    await app.close();
  });
});
