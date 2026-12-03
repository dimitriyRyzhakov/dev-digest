import { describe, it, expect } from 'vitest';
import type { GitPathCommit, PrDetail, RepoRef } from '@devdigest/shared';
import { BlastRadius, PrHistory } from '@devdigest/shared';
import { BlastService } from '../src/modules/blast/service.js';
import type { BlastDeps, BlastLog } from '../src/modules/blast/ports.js';
import type { BlastIndexInput, BlastPullInput } from '../src/modules/blast/domain.js';
import { MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';
import { ConfigError, NotFoundError } from '../src/platform/errors.js';

const PULL: BlastPullInput = {
  repoId: 'repo-1',
  owner: 'acme',
  name: 'web',
  number: 10,
  base: 'main',
  paths: ['src/a.ts', 'src/b.ts'],
};

const INDEX: BlastIndexInput = {
  changedSymbols: [{ file: 'src/a.ts', name: 'foo', kind: 'function' }],
  callers: [
    { file: 'src/x.ts', symbol: 'handler', viaSymbol: 'foo', viaFile: 'src/a.ts', line: 3, rank: 0.5 },
  ],
  factsByFile: { 'src/x.ts': { endpoints: ['GET /x'], crons: [] } },
  degraded: false,
};

/** GitHub fake with per-number details; a number in `failing` rejects. */
class PerNumberGitHub extends MockGitHubClient {
  public requested: number[] = [];
  constructor(
    private details: Record<number, Partial<PrDetail>>,
    private failing: number[] = [],
  ) {
    super();
  }
  override async getPullRequest(repo: RepoRef, n: number): Promise<PrDetail> {
    this.requested.push(n);
    if (this.failing.includes(n)) throw new Error('GitHub 502');
    const base = await super.getPullRequest(repo, n);
    return { ...base, ...this.details[n] };
  }
}

function commit(message: string, files: string[], date = '2026-11-01T00:00:00Z'): GitPathCommit {
  return { sha: message, message, author: 'dev', date, files };
}

function build(over: Partial<BlastDeps> & { pull?: BlastPullInput | null } = {}) {
  const blastCalls: Array<{ repoId: string; paths: string[] }> = [];
  const deps: BlastDeps = {
    store: { getPull: async () => (over.pull === undefined ? PULL : over.pull) },
    blast: async (repoId, paths) => {
      blastCalls.push({ repoId, paths });
      return INDEX;
    },
    logPaths: async () => [],
    github: async () => new MockGitHubClient(),
    ...over,
  };
  return { svc: new BlastService(deps), blastCalls };
}

function captureLog(): { log: BlastLog; lines: Array<{ fields: Record<string, unknown>; msg: string }> } {
  const lines: Array<{ fields: Record<string, unknown>; msg: string }> = [];
  return { log: { info: (fields, msg) => lines.push({ fields, msg }) }, lines };
}

describe('BlastService.getBlast', () => {
  it('404 when the PR is not in the workspace', async () => {
    const { svc, blastCalls } = build({ pull: null });
    await expect(svc.getBlast('ws', 'pr', captureLog().log)).rejects.toBeInstanceOf(NotFoundError);
    expect(blastCalls).toHaveLength(0);
  });

  it('reads the index once, maps the result and logs one line', async () => {
    const { svc, blastCalls } = build();
    const { log, lines } = captureLog();
    const out = await svc.getBlast('ws', 'pr-1', log);
    expect(blastCalls).toEqual([{ repoId: 'repo-1', paths: ['src/a.ts', 'src/b.ts'] }]);
    expect(BlastRadius.parse(out)).toEqual(out);
    expect(out.downstream[0]!.endpoints_affected).toEqual(['GET /x']);
    expect(lines).toHaveLength(1);
    expect(lines[0]!.msg).toBe('blast: served from index');
    expect(lines[0]!.fields).toMatchObject({
      prId: 'pr-1',
      repoId: 'repo-1',
      degraded: false,
      reason: null,
      symbols: 1,
      callers: 1,
    });
    expect(typeof lines[0]!.fields.ms).toBe('number');
  });
});

describe('BlastService.getHistory', () => {
  it('404 when the PR is unknown', async () => {
    const { svc } = build({ pull: null });
    await expect(svc.getHistory('ws', 'pr')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('happy path: prior PRs with metadata, current PR excluded, notes = first sentence', async () => {
    const git = new MockGitClient({
      pathLog: [
        commit('current (#10)', ['src/a.ts']),
        commit('cache layer (#7)', ['src/a.ts', 'src/zzz.ts'], '2026-11-07T00:00:00Z'),
        commit('Merge pull request #3 from acme/x', ['src/b.ts'], '2026-10-03T00:00:00Z'),
      ],
    });
    const gh = new PerNumberGitHub({
      7: { title: 'Cache layer', author: 'ana', merged_at: '2026-11-07T10:00:00Z', body: 'Adds a cache. More.' },
      3: { title: 'Old', author: 'bo', merged_at: null, body: null },
    });
    const { svc } = build({
      logPaths: (repo, ref, paths, limit) => git.logPaths(repo, ref, paths, limit),
      github: async () => gh,
    });
    const out = await svc.getHistory('ws', 'pr-1');
    expect(PrHistory.parse(out)).toEqual(out);
    expect(git.pathLogCalls).toEqual([{ ref: 'main', paths: ['src/a.ts', 'src/b.ts'], limit: 50 }]);
    expect(gh.requested).toEqual([7, 3]);
    expect(out.history).toEqual([
      {
        pr_number: 7,
        title: 'Cache layer',
        author: 'ana',
        merged_at: '2026-11-07T10:00:00Z',
        files_overlap: ['src/a.ts'],
        notes: 'Adds a cache.',
      },
      {
        pr_number: 3,
        title: 'Old',
        author: 'bo',
        merged_at: '2026-10-03T00:00:00Z',
        files_overlap: ['src/b.ts'],
        notes: '',
      },
    ]);
  });

  it('caps at 5 prior PRs and at 10 files passed to git', async () => {
    const pull = { ...PULL, paths: Array.from({ length: 15 }, (_, i) => `src/f${i}.ts`) };
    const git = new MockGitClient({
      pathLog: Array.from({ length: 8 }, (_, i) => commit(`c (#${i + 1})`, ['src/f0.ts'])),
    });
    const gh = new PerNumberGitHub({});
    const { svc } = build({
      pull,
      logPaths: (repo, ref, paths, limit) => git.logPaths(repo, ref, paths, limit),
      github: async () => gh,
    });
    const out = await svc.getHistory('ws', 'pr-1');
    expect(git.pathLogCalls[0]!.paths).toHaveLength(10);
    expect(out.history.map((h) => h.pr_number)).toEqual([1, 2, 3, 4, 5]);
    expect(gh.requested).toHaveLength(5);
  });

  it('no PR numbers in the log → [] without calling GitHub', async () => {
    let githubCalled = false;
    const { svc } = build({
      logPaths: async () => [commit('plain commit', ['src/a.ts'])],
      github: async () => {
        githubCalled = true;
        return new MockGitHubClient();
      },
    });
    expect(await svc.getHistory('ws', 'pr-1')).toEqual({ history: [] });
    expect(githubCalled).toBe(false);
  });

  it('github() throwing ConfigError (no token) → { history: [] }', async () => {
    const { svc } = build({
      logPaths: async () => [commit('x (#7)', ['src/a.ts'])],
      github: async () => {
        throw new ConfigError('GITHUB_TOKEN is not configured');
      },
    });
    expect(await svc.getHistory('ws', 'pr-1')).toEqual({ history: [] });
  });

  it('one getPullRequest rejecting → the others are kept', async () => {
    const gh = new PerNumberGitHub({ 8: { title: 'Kept' } }, [7]);
    const { svc } = build({
      logPaths: async () => [commit('a (#7)', ['src/a.ts']), commit('b (#8)', ['src/a.ts'])],
      github: async () => gh,
    });
    const out = await svc.getHistory('ws', 'pr-1');
    expect(out.history.map((h) => h.pr_number)).toEqual([8]);
    expect(out.history[0]!.title).toBe('Kept');
  });

  it('git throwing → { history: [] }', async () => {
    const { svc } = build({
      logPaths: async () => {
        throw new Error('git exploded');
      },
    });
    expect(await svc.getHistory('ws', 'pr-1')).toEqual({ history: [] });
  });
});
