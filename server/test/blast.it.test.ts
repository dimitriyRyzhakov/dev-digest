import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { BlastRadius, PrHistory } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () =>
  loadConfig({ ...process.env, NODE_ENV: 'test', REPO_INTEL_ENABLED: 'true' } as NodeJS.ProcessEnv);

let seq = 0;
const DECL = 'src/helpers.ts';

d('M4 blast radius (Testcontainers pg)', () => {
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

  function appWith() {
    const llm = new MockLLMProvider('openai', { structured: { verdict: 'approve', summary: 'ok', score: 100, findings: [] } });
    const appP = buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({
          diff: '',
          pathLog: [
            { sha: 's1', message: 'Tidy helpers (#7)', author: 'ana', date: '2026-11-07T00:00:00Z', files: [DECL] },
          ],
        }),
        github: new MockGitHubClient({ detail: { body: 'Tidies helpers. Second sentence.', merged_at: null } }),
        llm: { openai: llm, openrouter: llm, anthropic: llm },
      },
    });
    return { appP, llm };
  }

  /** A PR changing `src/helpers.ts`, with an indexed repo: 25 callers of `fmt`, a self-ref, facts. */
  async function setupIndexedPr(ws = workspaceId, status: 'full' | 'partial' = 'full') {
    const name = `blast-${seq++}`;
    const db = pg.handle.db;
    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId: ws, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const repoId = repo!.id;
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId: ws,
        repoId,
        number: 482,
        title: 'Change helpers',
        author: 'marisa.koch',
        branch: 'feat/helpers',
        base: 'main',
        headSha: 'a1b2c3d4',
        additions: 3,
        deletions: 1,
        filesCount: 1,
        status: 'needs_review',
      })
      .returning();
    await db.insert(t.prFiles).values([{ prId: pr!.id, path: DECL, additions: 3, deletions: 1 }]);

    await db.insert(t.repoIndexState).values({
      repoId,
      lastIndexedSha: 'a1b2c3d4',
      indexerVersion: 2,
      status,
      filesIndexed: 30,
      filesSkipped: 0,
      stats: {},
    });

    const callerFiles = Array.from({ length: 25 }, (_, i) => `src/routes/r${String(i).padStart(2, '0')}.ts`);
    await db.insert(t.symbols).values([
      { repoId, path: DECL, name: 'fmt', kind: 'function', line: 1, endLine: 5, exported: true },
      { repoId, path: DECL, name: 'parse', kind: 'function', line: 10, endLine: 20, exported: true },
      ...callerFiles.map((f) => ({ repoId, path: f, name: 'handler', kind: 'function', line: 1, endLine: 30, exported: true })),
    ]);
    await db.insert(t.references).values([
      // Self-reference: `parse` calls `fmt` inside the declaring file.
      { repoId, fromPath: DECL, toSymbol: 'fmt', line: 12, declFile: DECL },
      ...callerFiles.map((f) => ({ repoId, fromPath: f, toSymbol: 'fmt', line: 7, declFile: DECL })),
      { repoId, fromPath: callerFiles[0]!, toSymbol: 'parse', line: 9, declFile: DECL },
    ]);
    await db.insert(t.fileRank).values([
      { repoId, filePath: DECL, pagerank: 0.99, hotness: 0, rank: 0.99, percentile: 100 },
      ...callerFiles.map((f, i) => ({ repoId, filePath: f, pagerank: i / 100, hotness: 0, rank: i / 100, percentile: i })),
    ]);
    await db.insert(t.fileFacts).values(
      callerFiles.map((f, i) => ({
        repoId,
        filePath: f,
        endpoints: i === 24 ? ['GET /api/items'] : [],
        crons: i === 23 ? ['0 * * * *'] : [],
      })),
    );
    return { pr: pr!, repoId };
  }

  it('serves the blast radius from the index: capped callers, no self-callers, endpoints', async () => {
    const { appP, llm } = appWith();
    const app = await appP;
    const { pr } = await setupIndexedPr();

    const res = await app.inject({ method: 'GET', url: `/pulls/${pr.id}/blast` });
    expect(res.statusCode).toBe(200);
    const blast = BlastRadius.parse(res.json());
    expect(blast.degraded).toBe(false);
    expect(blast.reason).toBeUndefined();
    expect(blast.changed_symbols.map((s) => s.name).sort()).toEqual(['fmt', 'parse']);

    const fmt = blast.downstream.find((x) => x.symbol === 'fmt')!;
    expect(fmt.callers.length).toBeGreaterThanOrEqual(2);
    expect(fmt.callers.length).toBeLessThanOrEqual(20);
    expect(fmt.callers[0]!.file).toBe('src/routes/r24.ts');
    expect(fmt.endpoints_affected).toEqual(['GET /api/items']);
    expect(fmt.crons_affected).toEqual(['0 * * * *']);
    for (const impact of blast.downstream) {
      expect(impact.callers.map((c) => c.file)).not.toContain(DECL);
      expect(impact.callers.length).toBeLessThanOrEqual(20);
    }
    expect(blast.summary).toMatch(/^2 changed symbols, \d+ callers, 1 endpoints, 1 cron affected\.$/);
    expect(llm.calls).toHaveLength(0);
    await app.close();
  });

  it('partial index → degraded with reason index_partial', async () => {
    const { appP } = appWith();
    const app = await appP;
    const { pr } = await setupIndexedPr(workspaceId, 'partial');
    const blast = BlastRadius.parse((await app.inject({ method: 'GET', url: `/pulls/${pr.id}/blast` })).json());
    expect(blast.degraded).toBe(true);
    expect(blast.reason).toBe('index_partial');
    expect(blast.downstream.length).toBeGreaterThan(0);
    expect(blast.summary.endsWith(' (index: index_partial)')).toBe(true);
    await app.close();
  });

  it('404 envelope for an unknown id and for another workspace\'s PR (blast + history)', async () => {
    const { appP } = appWith();
    const app = await appP;
    const [otherWs] = await pg.handle.db.insert(t.workspaces).values({ name: `other-blast-${seq}` }).returning();
    const { pr: foreign } = await setupIndexedPr(otherWs!.id);

    for (const suffix of ['blast', 'history']) {
      const res = await app.inject({ method: 'GET', url: `/pulls/${foreign.id}/${suffix}` });
      expect(res.statusCode).toBe(404);
      expect(res.json()).toMatchObject({ error: { code: 'not_found' } });
      const unknown = await app.inject({
        method: 'GET',
        url: `/pulls/00000000-0000-4000-8000-000000000000/${suffix}`,
      });
      expect(unknown.statusCode).toBe(404);
      expect(unknown.json()).toMatchObject({ error: { code: 'not_found' } });
    }
    await app.close();
  });

  it('GET /pulls/:id/history → prior PRs parsed with PrHistory, no LLM call', async () => {
    const { appP, llm } = appWith();
    const app = await appP;
    const { pr } = await setupIndexedPr();
    const res = await app.inject({ method: 'GET', url: `/pulls/${pr.id}/history` });
    expect(res.statusCode).toBe(200);
    const history = PrHistory.parse(res.json());
    expect(history.history).toHaveLength(1);
    expect(history.history[0]).toMatchObject({
      pr_number: 7,
      merged_at: '2026-11-07T00:00:00Z',
      files_overlap: [DECL],
      notes: 'Tidies helpers.',
    });
    expect(llm.calls).toHaveLength(0);
    await app.close();
  });
});
