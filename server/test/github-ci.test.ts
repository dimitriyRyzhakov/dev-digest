import { afterEach, describe, expect, it, vi } from 'vitest';
import { OctokitGitHubClient } from '../src/adapters/github/octokit.js';

const REPO = { owner: 'acme', name: 'api' };

interface Call {
  method: string;
  path: string;
  body: Record<string, unknown> | null;
}

/** Answers GitHub requests from `routes` ("METHOD /path" → JSON); anything else is 404. */
function stubGitHub(routes: Record<string, unknown>): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', async (url: string, init: { method?: string; body?: string } = {}) => {
    const path = decodeURIComponent(new URL(url).pathname).replace('/repos/acme/api', '');
    const method = init.method ?? 'GET';
    calls.push({ method, path, body: init.body ? JSON.parse(init.body) : null });
    const body = routes[`${method} ${path}`];
    return new Response(JSON.stringify(body ?? { message: 'Not Found' }), {
      status: body === undefined ? 404 : 200,
      headers: { 'content-type': 'application/json' },
    });
  });
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe('OctokitGitHubClient for Export to CI', () => {
  const routes = {
    'GET /git/ref/heads/main': { object: { sha: 'main-sha' } },
    'GET /git/ref/heads/devdigest/ci': { object: { sha: 'old-sha' } },
    'GET /git/commits/main-sha': { tree: { sha: 'main-tree' } },
    'GET /git/commits/old-sha': { tree: { sha: 'old-tree' } },
    'POST /git/blobs': { sha: 'blob' },
    'POST /git/trees': { sha: 'tree' },
    'POST /git/commits': { sha: 'new-sha' },
    'PATCH /git/refs/heads/devdigest/ci': {},
  };
  const payload = { branch: 'devdigest/ci', base: 'main', message: 'm', files: [{ path: 'a', contents: 'x' }] };
  const parents = (calls: Call[]) =>
    calls.find((c) => c.method === 'POST' && c.path === '/git/commits')!.body!.parents;

  it('reset starts from the base branch and never writes to it', async () => {
    const calls = stubGitHub(routes);
    await new OctokitGitHubClient('t').commitFiles(REPO, { ...payload, reset: true });
    expect(parents(calls)).toEqual(['main-sha']);
    expect(calls.filter((c) => c.method === 'PATCH').map((c) => [c.path, c.body!.force])).toEqual([
      ['/git/refs/heads/devdigest/ci', true],
    ]);
  });

  it('without reset it builds on the existing branch', async () => {
    const calls = stubGitHub(routes);
    await new OctokitGitHubClient('t').commitFiles(REPO, payload);
    expect(parents(calls)).toEqual(['old-sha']);
  });

  it('finds the PR of a run by head branch when GitHub lists none', async () => {
    const wfRun = {
      id: 1,
      run_attempt: 1,
      conclusion: 'success',
      created_at: '2026-12-25T10:00:00Z',
      run_started_at: '2026-12-25T10:00:05Z',
      html_url: 'https://github.com/acme/api/actions/runs/1',
      pull_requests: [],
      head_branch: 'feat',
      repository: { id: 1 },
      head_repository: { id: 1 },
    };
    const pull = (number: number, created_at: string, from = 'acme/api') => ({
      number,
      created_at,
      updated_at: '2026-12-25T11:00:00Z',
      head: { ref: 'feat', repo: { full_name: from } },
      base: { repo: { full_name: 'acme/api' } },
    });
    stubGitHub({
      'GET /actions/workflows/devdigest-review.yml/runs': { total_count: 1, workflow_runs: [wfRun] },
      'GET /pulls': [
        pull(9, '2026-12-25T10:30:00Z'), // opened after the run
        pull(8, '2026-12-25T09:30:00Z', 'fork/api'),
        pull(7, '2026-12-25T09:00:00Z'),
      ],
    });
    const runs = await new OctokitGitHubClient('t').listWorkflowRuns(
      REPO,
      'devdigest-review.yml',
      '2026-12-20T00:00:00.000Z',
    );
    expect(runs).toMatchObject([{ id: '1', attempt: 1, pr_number: 7 }]);
  });

  it.each([
    ['a fork', { id: 2 }],
    ['a deleted repository', null],
  ])('marks a run from %s and does not look up its PR', async (_name, head_repository) => {
    const calls = stubGitHub({
      'GET /actions/workflows/x.yml/runs': {
        total_count: 1,
        workflow_runs: [{ id: 1, conclusion: 'success', head_branch: 'feat', repository: { id: 1 }, head_repository }],
      },
    });
    const runs = await new OctokitGitHubClient('t').listWorkflowRuns(REPO, 'x.yml', '2026-12-20T00:00:00.000Z');
    expect(runs).toMatchObject([{ from_fork: true, pr_number: null }]);
    expect(calls).toHaveLength(1);
  });

  it('answers empty when the workflow or directory does not exist', async () => {
    stubGitHub({});
    const gh = new OctokitGitHubClient('t');
    expect(await gh.listWorkflowRuns(REPO, 'x.yml', '2026-12-20T00:00:00.000Z')).toEqual([]);
    expect(await gh.listDir(REPO, '.devdigest/agents', 'main')).toEqual([]);
  });

  it('does not download an oversized artifact', async () => {
    const calls = stubGitHub({
      'GET /actions/runs/1/artifacts': {
        total_count: 1,
        artifacts: [
          { id: 5, name: 'r', expired: false, created_at: '2026-12-25T10:01:00Z', size_in_bytes: 101 },
        ],
      },
    });
    const bytes = await new OctokitGitHubClient('t').downloadRunArtifact(REPO, '1', {
      name: 'r',
      notBefore: '2026-12-25T10:00:00Z',
      maxBytes: 100,
    });
    expect(bytes).toBeNull();
    expect(calls).toHaveLength(1);
  });
});
