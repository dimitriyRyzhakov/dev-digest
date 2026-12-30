import { afterAll, beforeAll, expect, it, describe } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { CiExport, CiInstallation, CiRun, type GhWorkflowRun } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockEmbedder, MockGitClient, MockGitHubClient, type MockGitHubOptions } from '../src/adapters/mocks.js';
import { zipTextFiles } from '../src/adapters/skill-archive/index.js';
import * as t from '../src/db/schema.js';

const d = (await dockerAvailable()) ? describe : describe.skip;

const result = (findings: number) =>
  zipTextFiles([
    {
      path: 'devdigest-result.json',
      contents: JSON.stringify({
        findings_count: findings,
        cost_usd: 0.02,
        duration_ms: 1500,
        agent: 'x',
        verdict: 'request_changes',
      }),
    },
  ]);

const run = (id: string, attempt = 1): GhWorkflowRun => ({
  id,
  attempt,
  conclusion: 'failure',
  created_at: new Date().toISOString(),
  started_at: new Date().toISOString(),
  html_url: `https://github.com/acme/x/actions/runs/${id}`,
  pr_number: 12,
  head_branch: 'feat',
  from_fork: false,
});

let seq = 0;

d('Export to CI (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let dir: string;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'devdigest-ci-it-'));
    writeFileSync(join(dir, 'index.js'), '/* runner */');
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
    rmSync(dir, { recursive: true, force: true });
  });

  async function setup(github: MockGitHubOptions = {}) {
    const db = pg.handle.db;
    const n = seq++;
    const repo = `acme/ci-${n}`;
    // The mock answers the same runs for every repository, so keep only this one installed.
    await db.delete(t.ciInstallations);
    const [repoRow] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: `ci-${n}`, fullName: repo })
      .returning();
    const newAgent = async (name: string) =>
      (
        await db
          .insert(t.agents)
          .values({ workspaceId, name, provider: 'openrouter', model: 'm', systemPrompt: 'Review.' })
          .returning()
      )[0]!;
    const agent = await newAgent(`CI agent ${n}`);
    const appWith = (opts: MockGitHubOptions) =>
      buildApp({
        config: loadConfig({
          ...process.env,
          NODE_ENV: 'test',
          DEVDIGEST_RUNNER_BUNDLE: join(dir, 'index.js'),
        } as NodeJS.ProcessEnv),
        db,
        overrides: { embedder: new MockEmbedder(), git: new MockGitClient(), github: new MockGitHubClient(opts) },
      });
    const app = await appWith(github);
    const exportCi = (agentId = agent.id, a = app) =>
      a.inject({ method: 'POST', url: `/agents/${agentId}/export-ci`, payload: { repo } });
    const runs = async (a = app) => {
      const res = await a.inject({ method: 'GET', url: `/ci/runs?repo=${encodeURIComponent(repo)}` });
      return CiRun.array().parse(res.json());
    };
    return { db, repo, repoId: repoRow!.id, agent, newAgent, app, appWith, exportCi, runs };
  }

  it('export → import → list; repeated imports keep one row and a re-run updates it', async () => {
    const s = await setup({ workflowRuns: [run('r1')], artifacts: { r1: result(2) } });
    const exported = await s.exportCi();
    expect(exported.statusCode).toBe(200);
    expect(CiExport.parse(exported.json()).pr_url).toContain('/pull/1');

    await Promise.all([1, 2].map(() => s.app.inject({ method: 'POST', url: '/ci/import' })));
    expect(await s.runs()).toMatchObject([
      {
        agent_name: s.agent.name,
        repo: s.repo,
        pr_number: 12,
        status: 'succeeded',
        verdict: 'request_changes',
        findings_count: 2,
        cost_usd: 0.02,
        duration_ms: 1500,
      },
    ]);

    const rerun = await s.appWith({ workflowRuns: [run('r1', 2)], artifacts: { r1: result(0) } });
    await rerun.inject({ method: 'POST', url: '/ci/import' });
    const rows = await s.runs(rerun);
    expect(rows.map((r) => r.findings_count)).toEqual([0]);
    await Promise.all([s.app.close(), rerun.close()]);
  });

  it('exports only skills enabled both globally and for the agent', async () => {
    const s = await setup();
    const add = async (name: string, order: number, enabled: boolean, linkEnabled: boolean) => {
      const [skill] = await s.db
        .insert(t.skills)
        .values({ workspaceId, name, description: 'd', type: 'custom', source: 'manual', body: name, enabled })
        .returning();
      await s.db.insert(t.agentSkills).values({ agentId: s.agent.id, skillId: skill!.id, order, enabled: linkEnabled });
    };
    await add('Skill on', 0, true, true);
    await add('Skill off globally', 1, false, true);
    await add('Skill off for agent', 2, true, false);
    const { files } = CiExport.parse((await s.exportCi()).json());
    expect(files.map((f) => f.path).filter((p) => p.includes('/skills/'))).toEqual([
      '.devdigest/skills/skill-on.md',
    ]);
    await s.app.close();
  });

  it('shows the installation as PR open, then active with its last run, then not at all', async () => {
    const s = await setup();
    await s.exportCi();
    const list = async (a = s.app) =>
      CiInstallation.array().parse(
        (await a.inject({ method: 'GET', url: `/agents/${s.agent.id}/ci/installations` })).json(),
      );
    expect(await list()).toMatchObject([{ repo: s.repo, state: 'pr_open', agent_version: 1, last_run: null }]);

    const [row] = await s.db.select().from(t.ciInstallations).where(eq(t.ciInstallations.repo, s.repo));
    const merged = await s.appWith({
      dirs: { 'main:.devdigest/agents': [row!.manifestFile!] },
      workflowRuns: [run(`m-${s.repo}`)],
    });
    await merged.inject({ method: 'POST', url: '/ci/import' });
    expect(await list(merged)).toMatchObject([{ state: 'active', last_run: { status: 'failed' } }]);

    const gone = await s.appWith({});
    await gone.inject({ method: 'POST', url: '/ci/import' });
    expect(await list(gone)).toEqual([]);
    await Promise.all([s.app.close(), merged.close(), gone.close()]);
  });

  it('keeps one installation per repository and moves it to a newly exported agent', async () => {
    const s = await setup();
    await Promise.all([s.exportCi(), s.exportCi()]);
    const rows = () => s.db.select().from(t.ciInstallations).where(eq(t.ciInstallations.repo, s.repo));
    const [before, ...extra] = await rows();
    expect(extra).toEqual([]);

    // The first agent's files are gone from GitHub: a new client has no open PR.
    const other = await s.newAgent('Another agent');
    const app = await s.appWith({});
    expect((await s.exportCi(other.id, app)).statusCode).toBe(200);
    const after = await rows();
    expect(after).toHaveLength(1);
    expect(after[0]!.agentId).toBe(other.id);
    expect(after[0]!.installedAt.getTime()).toBeGreaterThan(before!.installedAt.getTime());
    await Promise.all([s.app.close(), app.close()]);
  });

  it('keeps imported runs after the agent and the repository are deleted', async () => {
    const s = await setup({ workflowRuns: [run('k1')] });
    await s.exportCi();
    await s.app.inject({ method: 'POST', url: '/ci/import' });
    await s.db.delete(t.agents).where(eq(t.agents.id, s.agent.id));
    await s.db.delete(t.repos).where(eq(t.repos.id, s.repoId));
    expect(await s.runs()).toMatchObject([{ agent_id: null, agent_name: null, repo: s.repo }]);
    await s.app.close();
  });

  it('leaves PR run history and skill statistics unchanged', async () => {
    const s = await setup({ workflowRuns: [run('p1')] });
    const [pr] = await s.db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: s.repoId,
        number: 12,
        title: 'T',
        author: 'a',
        branch: 'b',
        base: 'main',
        headSha: 'abc',
        status: 'needs_review',
      })
      .returning();
    const [skill] = await s.db
      .insert(t.skills)
      .values({ workspaceId, name: 'Secrets', description: 'd', type: 'custom', source: 'manual', body: '# S' })
      .returning();
    await s.db.insert(t.agentSkills).values({ agentId: s.agent.id, skillId: skill!.id, order: 0 });
    // One local run without the skill, so the pull rate has a denominator.
    await s.db.insert(t.agentRuns).values({ workspaceId, agentId: s.agent.id, prId: pr!.id, status: 'done' });

    const read = async () => ({
      history: (await s.app.inject({ method: 'GET', url: `/pulls/${pr!.id}/runs` })).json(),
      stats: (await s.app.inject({ method: 'GET', url: `/skills/${skill!.id}/stats` })).json(),
    });
    const before = await read();
    expect(before.history).toHaveLength(1);
    await s.exportCi();
    await s.app.inject({ method: 'POST', url: '/ci/import' });
    const ci = await s.db
      .select()
      .from(t.agentRuns)
      .where(and(eq(t.agentRuns.agentId, s.agent.id), eq(t.agentRuns.source, 'ci')));
    expect(ci).toHaveLength(1);
    expect(await read()).toEqual(before);
    await s.app.close();
  });
});
