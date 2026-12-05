import { describe, expect, it, vi } from 'vitest';
import type { RunResult } from '@devdigest/shared';
import { abortableSleep, waitForRun, type RunReader } from '../src/domain/wait.js';

function runResult(status: string | null): RunResult {
  return {
    run: {
      run_id: 'r1',
      agent_id: 'a1',
      agent_name: 'Security',
      provider: 'openrouter',
      model: 'm',
      status,
      error: status === 'failed' ? 'boom' : null,
      duration_ms: null,
      tokens_in: null,
      tokens_out: null,
      cost_usd: null,
      findings_count: null,
      grounding: null,
      ran_at: null,
      score: null,
      blockers: null,
    },
    review: null,
  };
}

/** Fake clock: `sleep` advances time instantly. */
function fakeTime() {
  let t = 0;
  return {
    now: () => t,
    sleep: vi.fn(async (ms: number) => {
      t += ms;
    }),
  };
}

function reader(statuses: Array<string | null>): RunReader & { calls: number } {
  const api = {
    calls: 0,
    async getRun() {
      const status = statuses[Math.min(api.calls, statuses.length - 1)] ?? null;
      api.calls += 1;
      return runResult(status);
    },
  };
  return api;
}

describe('waitForRun', () => {
  it('returns done after polling through running', async () => {
    const time = fakeTime();
    const api = reader(['running', 'running', 'done']);
    const progress: number[] = [];
    const out = await waitForRun(api, 'r1', {
      budgetMs: 60_000,
      pollMs: 2_000,
      ...time,
      onProgress: (p) => {
        progress.push(p.poll);
      },
    });
    expect(out.state).toBe('done');
    expect(api.calls).toBe(3);
    expect(progress).toEqual([1, 2]);
    expect(time.sleep).toHaveBeenCalledTimes(2);
  });

  it.each(['failed', 'cancelled'] as const)('returns %s as terminal', async (status) => {
    const out = await waitForRun(reader([status]), 'r1', { budgetMs: 10_000, pollMs: 1_000, ...fakeTime() });
    expect(out.state).toBe(status);
    expect(out.state !== 'aborted' && out.result.run.status).toBe(status);
  });

  it('times out with the last result once the budget is spent', async () => {
    const time = fakeTime();
    const api = reader(['running']);
    const out = await waitForRun(api, 'r1', { budgetMs: 10_000, pollMs: 3_000, ...time });
    expect(out.state).toBe('timeout');
    if (out.state === 'timeout') {
      expect(out.waitedMs).toBe(10_000);
      expect(out.result.run.status).toBe('running');
    }
    // polls at 0, 3, 6, 9 and a final one at 10 s
    expect(api.calls).toBe(5);
    expect(time.sleep.mock.calls.map((c) => c[0])).toEqual([3_000, 3_000, 3_000, 1_000]);
  });

  it('stops polling when the signal aborts', async () => {
    const controller = new AbortController();
    const time = fakeTime();
    const api = reader(['running']);
    const out = await waitForRun(api, 'r1', {
      budgetMs: 60_000,
      pollMs: 1_000,
      signal: controller.signal,
      ...time,
      onProgress: (p) => {
        if (p.poll === 2) controller.abort();
      },
    });
    expect(out).toEqual({ state: 'aborted' });
    expect(api.calls).toBe(2);
  });

  it('returns aborted without polling when already aborted', async () => {
    const api = reader(['done']);
    const out = await waitForRun(api, 'r1', { budgetMs: 1_000, pollMs: 100, signal: AbortSignal.abort() });
    expect(out).toEqual({ state: 'aborted' });
    expect(api.calls).toBe(0);
  });

  it('maps a fetch error caused by abort to aborted, rethrows others', async () => {
    const controller = new AbortController();
    const aborting: RunReader = {
      async getRun() {
        controller.abort();
        throw new Error('aborted fetch');
      },
    };
    await expect(waitForRun(aborting, 'r1', { budgetMs: 1_000, pollMs: 100, signal: controller.signal })).resolves.toEqual({
      state: 'aborted',
    });
    const failing: RunReader = {
      async getRun() {
        throw new Error('api down');
      },
    };
    await expect(waitForRun(failing, 'r1', { budgetMs: 1_000, pollMs: 100 })).rejects.toThrow('api down');
  });

  it('ignores a throwing progress callback', async () => {
    const out = await waitForRun(reader(['running', 'done']), 'r1', {
      budgetMs: 10_000,
      pollMs: 1_000,
      ...fakeTime(),
      onProgress: () => {
        throw new Error('client gone');
      },
    });
    expect(out.state).toBe('done');
  });
});

describe('abortableSleep', () => {
  it('resolves early on abort', async () => {
    const controller = new AbortController();
    const started = Date.now();
    const pending = abortableSleep(10_000, controller.signal);
    controller.abort();
    await pending;
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});
