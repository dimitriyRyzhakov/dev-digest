import { describe, it, expect } from 'vitest';
import type { LLMProvider, OnboardingTour, StructuredRequest } from '@devdigest/shared';
import { MockGitClient, MockLLMProvider } from '../src/adapters/mocks.js';
import { OnboardingService } from '../src/modules/onboarding/service.js';
import type {
  OnboardingDeps,
  OnboardingStore,
  StoredTour,
  TourIndexState,
  TourRepo,
} from '../src/modules/onboarding/ports.js';
import { wrapUntrusted } from '../src/platform/prompt.js';
import { NotFoundError } from '../src/platform/errors.js';

const WS = '00000000-0000-4000-8000-000000000001';
const REPO = '00000000-0000-4000-8000-0000000000aa';
const SHA = 'a'.repeat(40);

class FakeStore implements OnboardingStore {
  repo: TourRepo | undefined = { id: REPO, workspaceId: WS, owner: 'acme', name: 'app' };
  stored: StoredTour | undefined;
  activeJob: string | null = null;
  saves: OnboardingTour[] = [];
  failures: string[] = [];
  async getRepo(ws: string, id: string) {
    return ws === WS && id === REPO ? this.repo : undefined;
  }
  async getTour() {
    return this.stored;
  }
  async saveTour(_id: string, tour: OnboardingTour) {
    this.saves.push(tour);
    this.stored = { tour, lastError: null, lastErrorAt: null };
    return true;
  }
  async recordFailure(_id: string, reason: string) {
    this.failures.push(reason);
    if (this.stored) this.stored = { ...this.stored, lastError: reason, lastErrorAt: new Date(0).toISOString() };
  }
  async findActiveJob() {
    return this.activeJob;
  }
}

const GOOD_DRAFT = {
  architecture: { prose: 'Starts in `src/server.ts`.', paths: ['src/server.ts'], diagram: null },
  critical_paths: [{ path: 'src/app.ts', reason: 'builds the app' }],
  run_locally: [{ command: 'pnpm install', comment: null }, { command: 'pnpm dev', comment: 'start' }],
  reading_path: [{ path: 'src/server.ts', why: 'entry' }],
  first_tasks: [{ title: 'Add a readiness probe', path: 'src/ready.ts', complexity: 'low' }],
};

function setup(opts: {
  state?: Partial<TourIndexState>;
  llm?: LLMProvider;
  blobs?: Record<string, string | { kind: 'not_found' | 'binary' | 'too_large' }>;
  timeoutMs?: number;
} = {}) {
  const store = new FakeStore();
  const git = new MockGitClient({
    blobs: opts.blobs ?? {
      'README.md': '# App',
      'package.json': JSON.stringify({ scripts: { dev: 'tsx src/server.ts' } }),
      'pnpm-lock.yaml': 'lock',
      '.env': 'SECRET=1',
      'src/server.ts': 'import { app } from "./app";',
      'src/app.ts': 'export const app = 1;',
    },
  });
  const llm = opts.llm ?? new MockLLMProvider('openai', { structured: GOOD_DRAFT });
  const enqueued: Array<{ workspaceId: string; repoId: string }> = [];
  const state: TourIndexState = { status: 'full', lastIndexedSha: SHA, filesIndexed: 6, ...opts.state };
  const deps: OnboardingDeps = {
    store,
    git,
    intel: {
      getIndexState: async () => state,
      getTopFilesByRank: async () => ['src/app.ts', 'src/server.ts'],
      getCriticalPaths: async () => [['src/server.ts', 'src/app.ts']],
      getEndpoints: async () => [],
    },
    tokens: { count: (text) => Math.ceil(text.length / 4) },
    resolveModel: async () => ({ provider: 'openai', model: 'm-1' }),
    llm: async () => llm,
    systemPrompt: async () => 'SYSTEM',
    wrap: wrapUntrusted,
    jobs: {
      enqueue: async (_ws, payload) => {
        enqueued.push(payload);
        return { id: `job-${enqueued.length}` };
      },
    },
    timeoutMs: opts.timeoutMs ?? 5_000,
    now: () => new Date('2026-12-06T10:00:00Z'),
  };
  return { service: new OnboardingService(deps), store, git, llm, enqueued };
}

function structuredCalls(llm: LLMProvider) {
  return (llm as MockLLMProvider).calls.filter((c) => c.method === 'completeStructured');
}

describe('OnboardingService.generate', () => {
  it('makes exactly one structured call with maxRetries 0 and stores a complete, grounded tour', async () => {
    const { service, store, llm, git } = setup();
    await service.generate({ workspaceId: WS, repoId: REPO });
    const calls = structuredCalls(llm);
    expect(calls).toHaveLength(1);
    const req = calls[0]!.req as StructuredRequest<unknown>;
    expect(req).toMatchObject({ model: 'm-1', maxRetries: 0, temperature: 0 });
    expect(git.blobReads.map((r) => r.path)).not.toContain('.env');
    expect(JSON.stringify(req.messages)).not.toContain('SECRET=1');
    expect(store.saves).toHaveLength(1);
    const tour = store.saves[0]!;
    expect(tour).toMatchObject({ status: 'complete', reason: null, commit_sha: SHA, model: 'm-1', files_indexed: 6, dropped_count: 0 });
    expect(tour.sections.run_locally.items.map((i) => i.command)).toEqual(['pnpm install', 'pnpm dev']);
  });

  it('schema failure with a stored tour → tour kept, last error recorded (AC-5)', async () => {
    const llm = new MockLLMProvider('openai', { structured: { not: 'a tour' } });
    const { service, store } = setup({ llm });
    const previous = { tour: null, lastError: null, lastErrorAt: null } as StoredTour;
    await service.generate({ workspaceId: WS, repoId: REPO }); // no tour yet → skeleton
    expect(store.saves).toHaveLength(1);
    const kept = store.saves[0]!;
    store.stored = { ...previous, tour: kept };
    await service.generate({ workspaceId: WS, repoId: REPO });
    expect(store.saves).toHaveLength(1);
    expect(store.stored?.tour).toBe(kept);
    expect(store.failures).toHaveLength(1);
    expect(store.failures[0]).toMatch(/^model call failed: /);
    expect(structuredCalls(llm)).toHaveLength(2);
  });

  it('schema failure without a tour → skeleton with the reason (AC-6, AC-27)', async () => {
    const llm = new MockLLMProvider('openai', { structured: { not: 'a tour' } });
    const { service, store } = setup({ llm });
    await service.generate({ workspaceId: WS, repoId: REPO });
    const tour = store.saves[0]!;
    expect(tour.status).toBe('skeleton');
    expect(tour.reason).toMatch(/^model call failed: /);
    expect(tour.model).toBeNull();
    expect(tour.cost_usd).toBeNull();
    expect(tour.sections.run_locally.items).toEqual([{ command: 'pnpm run dev', comment: null }]);
    expect(tour.sections.first_tasks.empty_reason).toBe('model_required');
  });

  it('failed index → skeleton without any model call (AC-29)', async () => {
    const { service, store, llm } = setup({ state: { status: 'failed', reason: 'graph crashed' } });
    await service.generate({ workspaceId: WS, repoId: REPO });
    expect(structuredCalls(llm)).toHaveLength(0);
    expect(store.saves[0]).toMatchObject({ status: 'skeleton', reason: 'index failed: graph crashed' });
  });

  it('failed index with a stored tour → kept, failure recorded, no call', async () => {
    const { service, store, llm } = setup({ state: { status: 'failed', reason: 'graph crashed' } });
    store.stored = { tour: null, lastError: null, lastErrorAt: null };
    await service.generate({ workspaceId: WS, repoId: REPO });
    // An old-shape row (tour null) is "no tour": skeleton is stored.
    expect(store.saves).toHaveLength(1);
    const tour = store.saves[0]!;
    await service.generate({ workspaceId: WS, repoId: REPO });
    expect(store.saves).toHaveLength(1);
    expect(store.stored?.tour).toBe(tour);
    expect(store.failures).toEqual(['index failed: graph crashed']);
    expect(structuredCalls(llm)).toHaveLength(0);
  });

  it('partial index → model sections + skeleton CP / reading marked incomplete (AC-28)', async () => {
    const { service, store, llm } = setup({ state: { status: 'partial', reason: 'index_partial' } });
    await service.generate({ workspaceId: WS, repoId: REPO });
    expect(structuredCalls(llm)).toHaveLength(1);
    const tour = store.saves[0]!;
    expect(tour.status).toBe('partial_index');
    expect(tour.reason).toBe('index_partial');
    expect(tour.sections.critical_paths).toMatchObject({ incomplete_reason: 'index_partial', items: [
      { path: 'src/server.ts', reason: null },
      { path: 'src/app.ts', reason: null },
    ] });
    expect(tour.sections.reading_path.incomplete_reason).toBe('index_partial');
    expect(tour.sections.first_tasks.items).toHaveLength(1);
    expect(tour.sections.architecture.prose).toContain('src/server.ts');
  });

  it('model timeout → skeleton with a timeout reason; generate never throws', async () => {
    const hanging = new MockLLMProvider('openai', { structured: GOOD_DRAFT });
    hanging.completeStructured = (() => new Promise(() => {})) as LLMProvider['completeStructured'];
    const { service, store } = setup({ llm: hanging, timeoutMs: 20 });
    await expect(service.generate({ workspaceId: WS, repoId: REPO })).resolves.toBeUndefined();
    expect(store.saves[0]).toMatchObject({ status: 'skeleton', reason: 'model call timed out after 0 s' });
  });

  it('counts a key file over the 1 MB read cap as dropped (AC-16)', async () => {
    const { service, store } = setup({
      blobs: {
        'README.md': '# App',
        'package.json': { kind: 'too_large' },
        'src/server.ts': 'x',
        'src/app.ts': 'y',
      },
    });
    await service.generate({ workspaceId: WS, repoId: REPO });
    // + `pnpm install` / `pnpm dev` are unbacked without package.json → 2 more.
    expect(store.saves[0]!.dropped_count).toBe(3);
  });

  it('discards the result when the repo vanished during the job (EC-21)', async () => {
    const { service, store } = setup();
    store.saveTour = async () => false;
    await expect(service.generate({ workspaceId: WS, repoId: REPO })).resolves.toBeUndefined();
    expect(store.stored).toBeUndefined();
    expect(store.failures).toEqual([]);
  });

  it('a repo unknown to the workspace makes no model call', async () => {
    const { service, store, llm } = setup();
    await service.generate({ workspaceId: WS, repoId: '00000000-0000-4000-8000-0000000000bb' });
    expect(structuredCalls(llm)).toHaveLength(0);
    expect(store.saves).toEqual([]);
  });

  it('never throws on an unexpected store error', async () => {
    const { service, store } = setup();
    store.getTour = async () => {
      throw new Error('db down');
    };
    await expect(service.generate({ workspaceId: WS, repoId: REPO })).resolves.toBeUndefined();
    expect(store.failures).toEqual(['generation failed: db down']);
  });
});

describe('OnboardingService.requestGeneration', () => {
  it('enqueues one job and answers accepted (AC-1)', async () => {
    const { service, enqueued } = setup();
    expect(await service.requestGeneration(WS, REPO)).toEqual({ state: 'accepted', job_id: 'job-1' });
    expect(enqueued).toEqual([{ workspaceId: WS, repoId: REPO }]);
  });

  it('answers running with the active job and enqueues nothing (AC-2)', async () => {
    const { service, store, enqueued } = setup();
    store.activeJob = 'job-x';
    expect(await service.requestGeneration(WS, REPO)).toEqual({ state: 'running', job_id: 'job-x' });
    expect(enqueued).toEqual([]);
  });

  it('two concurrent requests enqueue one job (per-repo lock, EC-16)', async () => {
    const { service, store, enqueued } = setup();
    const realEnqueue = service['deps'].jobs.enqueue;
    service['deps'].jobs.enqueue = async (ws, payload) => {
      const job = await realEnqueue(ws, payload);
      store.activeJob = job.id;
      return job;
    };
    const [a, b] = await Promise.all([service.requestGeneration(WS, REPO), service.requestGeneration(WS, REPO)]);
    expect(enqueued).toHaveLength(1);
    expect([a.state, b.state].sort()).toEqual(['accepted', 'running']);
  });

  it('no index state → not_indexed, no job (AC-3)', async () => {
    const { service, enqueued } = setup({ state: { status: 'degraded', lastIndexedSha: '', reason: 'no_data' } });
    expect(await service.requestGeneration(WS, REPO)).toEqual({ state: 'not_indexed', job_id: null });
    expect(enqueued).toEqual([]);
  });

  it('unknown repo → NotFoundError', async () => {
    const { service } = setup();
    await expect(service.requestGeneration(WS, '00000000-0000-4000-8000-0000000000bb')).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('OnboardingService.getState', () => {
  it('no tour → "no tour yet" with the index commit (AC-7, AC-9)', async () => {
    const { service } = setup();
    expect(await service.getState(WS, REPO)).toEqual({
      tour: null,
      index: { indexed: true, status: 'full', reason: null, commit_sha: SHA, files_indexed: 6 },
      generation: { running: false, job_id: null, last_error: null, last_error_at: null },
    });
  });

  it('not indexed → index.indexed false, no commit', async () => {
    const { service, store } = setup({ state: { status: 'degraded', lastIndexedSha: '', reason: 'no_data' } });
    store.activeJob = 'job-9';
    const state = await service.getState(WS, REPO);
    expect(state.index).toEqual({ indexed: false, status: null, reason: null, commit_sha: null, files_indexed: 0 });
    expect(state.generation).toMatchObject({ running: true, job_id: 'job-9' });
  });
});
