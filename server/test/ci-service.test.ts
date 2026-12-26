import { describe, expect, it, vi } from 'vitest';
import type { CiExportInput, GhWorkflowRun } from '@devdigest/shared';
import { CiService } from '../src/modules/ci/service.js';
import type { CiAgent } from '../src/modules/ci/domain.js';
import type { CiDeps, CiInstallTarget, ImportedRun, SaveInstallation } from '../src/modules/ci/ports.js';
import { MockGitHubClient, type MockGitHubOptions } from '../src/adapters/mocks.js';
import { FflateSkillArchive, zipTextFiles } from '../src/adapters/skill-archive/index.js';

const WS = 'ws';
const NOW = new Date('2026-12-26T12:00:00.000Z');
const REPO = { owner: 'acme', name: 'api', fullName: 'acme/api' };
const AGENTS_ON_MAIN = 'main:.devdigest/agents';
const AGENTS_IN_PR = 'devdigest/ci:.devdigest/agents';

const AGENT: CiAgent = {
  id: '12345678-0000-0000-0000-000000000000',
  name: 'Security Reviewer',
  version: 7,
  provider: 'openrouter',
  model: 'm',
  systemPrompt: 'Review.',
  strategy: 'single-pass',
  ciFailOn: 'critical',
};

const installation = (over: Partial<CiInstallTarget> = {}): CiInstallTarget => ({
  id: 'i1',
  agentId: AGENT.id,
  repo: REPO,
  manifestFile: 'security-reviewer.yaml',
  installedAt: new Date('2026-12-20T00:00:00.000Z'),
  ...over,
});

const run = (id: string, over: Partial<GhWorkflowRun> = {}): GhWorkflowRun => ({
  id,
  attempt: 1,
  conclusion: 'success',
  created_at: '2026-12-25T10:00:00Z',
  started_at: '2026-12-25T10:00:05Z',
  html_url: `https://github.com/acme/api/actions/runs/${id}`,
  pr_number: 5,
  head_branch: 'feat',
  from_fork: false,
  ...over,
});

const RESULT = {
  findings_count: 2,
  cost_usd: 0.01,
  duration_ms: 900,
  agent: 'Someone else',
  pr_number: 999,
  verdict: 'request_changes',
};

const archive = (contents: unknown) =>
  zipTextFiles([{ path: 'devdigest-result.json', contents: JSON.stringify(contents) }]);

function setup(
  opts: {
    github?: MockGitHubOptions;
    agent?: Partial<CiAgent>;
    installed?: { agentId: string; manifestFile: string | null };
    targets?: CiInstallTarget[];
    known?: Map<string, number>;
    bundle?: string | null;
  } = {},
) {
  const gh = new MockGitHubClient(opts.github);
  const saved: SaveInstallation[] = [];
  const runs: ImportedRun[] = [];
  const states: unknown[][] = [];
  const github = vi.fn(async () => gh);
  const deps: CiDeps = {
    store: {
      findRepo: async (_ws, name) => (name === REPO.fullName ? REPO : undefined),
      installationFor: async () => opts.installed,
      saveInstallation: async (_ws, input) => void saved.push(input),
      listForAgent: async () => [],
      listForImport: async () => opts.targets ?? [],
      setState: async (...args) => void states.push(args),
      knownRuns: async () => opts.known ?? new Map(),
      upsertRun: async (_ws, r) => void runs.push(r),
      listRuns: async () => [],
    },
    agents: {
      get: async () => ({ ...AGENT, ...opts.agent }),
      activeSkills: async () => [{ id: 's1', name: 'Secrets', body: '# Secrets' }],
    },
    github,
    readBundle: async () => (opts.bundle === undefined ? '/* runner */' : opts.bundle),
    zip: zipTextFiles,
    readZipText: (bytes, path, max) => new FflateSkillArchive().readText(bytes, path, max),
    now: () => NOW,
  };
  return { service: new CiService(deps), gh, github, saved, runs, states };
}

const input = (over: Partial<CiExportInput> = {}): CiExportInput => ({
  repo: REPO.fullName,
  action: 'open_pr',
  post_as: 'github_review',
  triggers: ['opened', 'synchronize'],
  ...over,
});

describe('CiService.export', () => {
  it('opens a PR from a fresh branch in one commit and records the installation', async () => {
    const { service, gh, saved } = setup();
    const res = await service.export(WS, AGENT.id, input());
    expect(gh.committed).toHaveLength(1);
    expect(gh.committed[0]).toMatchObject({ branch: 'devdigest/ci', base: 'main', reset: true });
    expect(gh.committed[0]!.files.map((f) => f.path)).toEqual(res.files.map((f) => f.path));
    expect(gh.openedPrs).toMatchObject([
      { title: 'Add DevDigest CI review', head: 'devdigest/ci', base: 'main' },
    ]);
    expect(res.pr_url).toBe('https://github.com/mock/mock/pull/1');
    expect(saved).toMatchObject([
      { repo: 'acme/api', agentVersion: 7, manifestFile: 'security-reviewer.yaml', state: 'pr_open' },
    ]);
  });

  it('adds a commit to the PR that is already open', async () => {
    const { service, gh } = setup();
    await service.export(WS, AGENT.id, input());
    await service.export(WS, AGENT.id, input());
    expect(gh.committed.map((c) => c.reset)).toEqual([true, false]);
    expect(gh.openedPrs).toHaveLength(1);
  });

  it('commits the workflow the user edited', async () => {
    const { service, gh } = setup();
    await service.export(WS, AGENT.id, input({ workflow: 'name: mine' }));
    const wf = gh.committed[0]!.files.find((f) => f.path.startsWith('.github/'));
    expect(wf!.contents).toBe('name: mine');
  });

  it('keeps the manifest file name of a renamed agent', async () => {
    const { service, saved } = setup({ installed: { agentId: AGENT.id, manifestFile: 'old-name.yaml' } });
    await service.export(WS, AGENT.id, input());
    expect(saved[0]!.manifestFile).toBe('old-name.yaml');
  });

  it.each<[string, Parameters<typeof setup>[0], RegExp]>([
    ['another provider', { agent: { provider: 'openai' } }, /OpenRouter only/],
    ['another agent on main', { github: { dirs: { [AGENTS_ON_MAIN]: ['other.yaml'] } } }, /another agent/],
    ['a default branch named devdigest/ci', { github: { defaultBranch: 'devdigest/ci' } }, /never commits/],
    ['a missing bundle', { bundle: null }, /agent-runner\/dist\/index\.js is missing/],
  ])('rejects %s without touching GitHub', async (_name, opts, message) => {
    const { service, gh, saved } = setup(opts);
    await expect(service.export(WS, AGENT.id, input())).rejects.toThrow(message);
    expect(gh.committed).toEqual([]);
    expect(gh.openedPrs).toEqual([]);
    expect(saved).toEqual([]);
  });

  it('previews and zips without calling GitHub, for any provider', async () => {
    const { service, github, saved } = setup({ agent: { provider: 'openai' } });
    const preview = await service.export(WS, AGENT.id, input({ action: 'files' }));
    const zip = await service.export(WS, AGENT.id, input({ action: 'zip' }));
    expect(preview.zip_base64).toBeNull();
    const bytes = new Uint8Array(Buffer.from(zip.zip_base64!, 'base64'));
    const manifest = new FflateSkillArchive().readText(bytes, '.devdigest/agents/security-reviewer.yaml', 9999);
    expect(manifest).toBe(zip.files[0]!.contents);
    expect(github).not.toHaveBeenCalled();
    expect(saved).toEqual([]);
  });

  it('refuses a repository that is not imported', async () => {
    await expect(setup().service.export(WS, AGENT.id, input({ repo: 'evil/x' }))).rejects.toThrow(/not imported/);
  });
});

describe('CiService.import', () => {
  const imported = (github: MockGitHubOptions, known?: Map<string, number>) =>
    setup({ targets: [installation()], github, known });

  it('stores a valid result, taking PR and link from GitHub and not from the file', async () => {
    const { service, runs } = imported({ workflowRuns: [run('1', { conclusion: 'failure' })], artifacts: { 1: archive(RESULT) } });
    expect(await service.import(WS)).toEqual({ failures: [] });
    expect(runs).toMatchObject([
      {
        runId: '1',
        agentId: AGENT.id,
        status: 'succeeded',
        verdict: 'request_changes',
        findingsCount: 2,
        prNumber: 5,
        url: 'https://github.com/acme/api/actions/runs/1',
      },
    ]);
  });

  it.each([
    ['missing', undefined],
    ['invalid', archive({ ...RESULT, findings_count: -1 })],
    ['not an archive', new Uint8Array([1, 2, 3])],
    ['too large when unpacked', archive({ ...RESULT, agent: 'x'.repeat(70_000) })],
  ])('stores a run whose result is %s as failed and empty', async (_name, bytes) => {
    const { service, runs } = imported({ workflowRuns: [run('1')], artifacts: bytes ? { 1: bytes } : {} });
    await service.import(WS);
    expect(runs).toMatchObject([
      { status: 'failed', verdict: null, findingsCount: null, costUsd: null, prNumber: 5 },
    ]);
  });

  it('ignores runs of the export branch', async () => {
    const { service, runs } = imported({ workflowRuns: [run('1', { head_branch: 'devdigest/ci' })] });
    await service.import(WS);
    expect(runs).toEqual([]);
  });

  it('ignores runs of a fork, whose author can forge the result', async () => {
    const { service, runs } = imported({ workflowRuns: [run('1', { from_fork: true }), run('2')] });
    await service.import(WS);
    expect(runs).toMatchObject([{ runId: '2' }]);
  });

  it('ignores skipped and already imported runs, but takes a re-run', async () => {
    const { service, runs } = imported(
      {
        workflowRuns: [run('1', { conclusion: 'skipped' }), run('2'), run('3', { attempt: 2 })],
      },
      new Map([['2', 1], ['3', 1]]),
    );
    await service.import(WS);
    expect(runs.map((r) => [r.runId, r.attempt])).toEqual([['3', 2]]);
  });

  it.each([
    ['active', { [AGENTS_ON_MAIN]: ['security-reviewer.yaml'] }],
    ['removed', { [AGENTS_IN_PR]: ['security-reviewer.yaml'] }],
  ])('marks the installation %s', async (state, dirs) => {
    // Without an open PR the export branch does not count.
    const { service, states } = imported({ dirs });
    await service.import(WS);
    expect(states).toEqual([['i1', state, null]]);
  });

  it('looks back to the installation date, at most 90 days', async () => {
    const { service, gh } = setup({
      targets: [installation(), installation({ id: 'i2', installedAt: new Date('2026-01-01T00:00:00Z') })],
    });
    const list = vi.spyOn(gh, 'listWorkflowRuns');
    await service.import(WS);
    const since = (list.mock.calls as unknown as string[][]).map((c) => c[2]);
    expect(since.sort()).toEqual(['2026-09-27T12:00:00.000Z', '2026-12-20T00:00:00.000Z']);
  });

  it('continues with the other repositories when one fails', async () => {
    const bad = { owner: 'acme', name: 'gone', fullName: 'acme/gone' };
    const { service, gh, runs } = setup({
      targets: [installation({ id: 'i2', repo: bad }), installation()],
      github: { workflowRuns: [run('1')] },
    });
    vi.spyOn(gh, 'getDefaultBranch').mockImplementation(async (repo) => {
      if (repo.name === 'gone') throw new Error('Not Found');
      return 'main';
    });
    expect(await service.import(WS)).toEqual({
      failures: [{ repo: 'acme/gone', message: 'GitHub: Not Found' }],
    });
    expect(runs).toHaveLength(1);
  });

  it('creates no GitHub client when nothing is installed', async () => {
    const { service, github } = setup();
    expect(await service.import(WS)).toEqual({ failures: [] });
    expect(github).not.toHaveBeenCalled();
  });
});
