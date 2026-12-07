import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { PrBriefResponse } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import { ProjectContextRepository } from '../src/modules/project-context/repository.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const FILE = 'src/limiter.ts';
const DIFF = `diff --git a/${FILE} b/${FILE}
--- a/${FILE}
+++ b/${FILE}
@@ -1,2 +1,3 @@
 export const limit = 10;
+export const burst = 20;
 export default limit;`;

const DRAFT = {
  summary: 'Adds a burst limit to the rate limiter.',
  risks: [{ title: 'Burst too high', file: FILE, line: 2, severity: 'medium', explanation: 'Clients may spike.' }],
  review_focus: [
    { file: FILE, line: 2, reason: 'New burst constant.' },
    { file: 'src/invented.ts', line: 1, reason: 'Hallucinated path.' },
  ],
};

let seq = 0;

d('M5 PR brief (Testcontainers pg)', () => {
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

  async function appWith(nodeEnv: 'test' | 'development' = 'test') {
    const llm = new MockLLMProvider('openai', { structuredBySchema: { PrBriefDraft: DRAFT } });
    const app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: nodeEnv } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: DIFF }),
        github: new MockGitHubClient(),
        llm: { openai: llm, anthropic: llm, openrouter: llm },
      },
    });
    return { app, llm };
  }

  async function setupPr() {
    const db = pg.handle.db;
    const name = `brief-${seq++}`;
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
        title: 'Add burst limit',
        author: 'ana',
        branch: 'feat/burst',
        base: 'main',
        headSha: 'a1b2c3d4',
        additions: 1,
        deletions: 0,
        filesCount: 1,
        status: 'needs_review',
        body: 'Adds a burst limit.',
      })
      .returning();
    await db.insert(t.prFiles).values([{ prId: pr!.id, path: FILE, additions: 1, deletions: 0 }]);
    return pr!.id;
  }

  const structuredCalls = (llm: MockLLMProvider) => llm.calls.filter((c) => c.method === 'completeStructured');

  it('GET with no stored brief → { brief: null } and no model call (AC-2)', async () => {
    const { app, llm } = await appWith();
    const prId = await setupPr();
    const res = await app.inject({ method: 'GET', url: `/pulls/${prId}/brief` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ brief: null });
    expect(llm.calls).toEqual([]);
    await app.close();
  });

  it('GET for an unknown PR → 404', async () => {
    const { app } = await appWith();
    const res = await app.inject({ method: 'GET', url: '/pulls/00000000-0000-0000-0000-000000000000/brief' });
    expect(res.statusCode).toBe(404);
    await app.close();
  });

  it('POST stores the grounded brief with the head SHA; GET returns it after a new push, no call (AC-3, AC-16)', async () => {
    const { app, llm } = await appWith();
    const prId = await setupPr();
    const post = await app.inject({ method: 'POST', url: `/pulls/${prId}/brief` });
    expect(post.statusCode).toBe(200);
    const { brief } = PrBriefResponse.parse(post.json());
    expect(structuredCalls(llm)).toHaveLength(1);
    expect(brief!.head_sha).toBe('a1b2c3d4');
    expect(brief!.review_focus).toEqual([{ file: FILE, line: 2, reason: 'New burst constant.' }]);
    expect(brief!.missing_inputs).toContain('no_intent');

    const [row] = await pg.handle.db.select().from(t.prBrief).where(eq(t.prBrief.prId, prId));
    expect(row!.json).toEqual(brief);

    await pg.handle.db.update(t.pullRequests).set({ headSha: 'ffff0000' }).where(eq(t.pullRequests.id, prId));
    const get = await app.inject({ method: 'GET', url: `/pulls/${prId}/brief` });
    expect(get.json()).toEqual({ brief });
    expect(structuredCalls(llm)).toHaveLength(1);
    await app.close();
  });

  it('a stored row in the pre-M5 shape reads as { brief: null } (AC-33, parse at the edge)', async () => {
    const { app, llm } = await appWith();
    const prId = await setupPr();
    await pg.handle.db.insert(t.prBrief).values({
      prId,
      json: { intent: { summary: 'old' }, blast: { files: [] }, risks: [], history: [] },
    });
    const res = await app.inject({ method: 'GET', url: `/pulls/${prId}/brief` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ brief: null });
    expect(llm.calls).toEqual([]);
    await app.close();
  });

  it('two concurrent POSTs for one PR make one model call and return the same brief (AC-18)', async () => {
    const { app, llm } = await appWith();
    const prId = await setupPr();
    const [a, b] = await Promise.all([
      app.inject({ method: 'POST', url: `/pulls/${prId}/brief` }),
      app.inject({ method: 'POST', url: `/pulls/${prId}/brief` }),
    ]);
    expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
    expect(structuredCalls(llm)).toHaveLength(1);
    expect(b.json()).toEqual(a.json());
    await app.close();
  });

  it('a failing model answers an error and keeps the previously stored brief (AC-23)', async () => {
    const good = await appWith();
    const prId = await setupPr();
    const first = await good.app.inject({ method: 'POST', url: `/pulls/${prId}/brief` });
    expect(first.statusCode).toBe(200);
    await good.app.close();

    const bad = new MockLLMProvider('openai', { structuredBySchema: { PrBriefDraft: { not: 'a brief' } } });
    const app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: DIFF }),
        github: new MockGitHubClient(),
        llm: { openai: bad, anthropic: bad, openrouter: bad },
      },
    });
    const res = await app.inject({ method: 'POST', url: `/pulls/${prId}/brief` });
    expect(res.statusCode).toBe(502);
    const get = await app.inject({ method: 'GET', url: `/pulls/${prId}/brief` });
    expect(get.json()).toEqual(first.json());
    await app.close();
  });

  it('ProjectContextRepository.agentsWithPaths lists attached docs per agent, by agent name then position', async () => {
    const db = pg.handle.db;
    const name = `brief-docs-${seq++}`;
    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const mk = async (agentName: string) =>
      (
        await db
          .insert(t.agents)
          .values({ workspaceId, name: agentName, provider: 'openai', model: 'm', systemPrompt: 's' })
          .returning()
      )[0]!;
    const zed = await mk(`zed-${seq}`);
    const alpha = await mk(`alpha-${seq}`);
    const other = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: `${name}-x`, fullName: `acme/${name}-x` })
      .returning();
    await db.insert(t.agentDocAttachments).values([
      { agentId: zed.id, repoId: repo!.id, path: 'docs/z2.md', position: 1 },
      { agentId: zed.id, repoId: repo!.id, path: 'docs/z1.md', position: 0 },
      { agentId: alpha.id, repoId: repo!.id, path: 'docs/a.md', position: 0 },
      { agentId: alpha.id, repoId: other[0]!.id, path: 'docs/other-repo.md', position: 0 },
    ]);
    const out = await new ProjectContextRepository(db).agentsWithPaths(repo!.id);
    expect(out.map((a) => [a.name, a.paths])).toEqual([
      [alpha.name, ['docs/a.md']],
      [zed.name, ['docs/z1.md', 'docs/z2.md']],
    ]);
  });

  it('answers 429 on the 6th generation within a minute (AC-19)', async () => {
    // The global rate-limit plugin is off under NODE_ENV=test → build with a non-test env.
    const { app } = await appWith('development');
    const prId = await setupPr();
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await app.inject({ method: 'POST', url: `/pulls/${prId}/brief` })).statusCode);
    expect(codes).toEqual([200, 200, 200, 200, 200, 429]);
    await app.close();
  });
});
