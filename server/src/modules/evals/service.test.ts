// Covers: EvalsService — empty set, active-run conflict, queued-before-runner, duplicate case, compare rules.
import { describe, expect, it, vi } from 'vitest';
import type { AgentEvalCase, AgentEvalCaseInput, AgentEvalRun } from '@devdigest/shared';
import { ConflictError, NotFoundError, ValidationError } from '../../platform/errors.js';
import { EvalsService } from './service.js';

const run = (over: Partial<AgentEvalRun> = {}): AgentEvalRun =>
  ({
    id: 'r1',
    agent_id: 'a1',
    status: 'queued',
    started_at: '2026-01-01T00:00:00.000Z',
    dataset_version: 1,
    config_version: 1,
    config_snapshot: {
      provider: 'openai',
      model: 'm',
      system_prompt: 'p',
      strategy: 'auto',
      skills: [{ id: 's1', name: 'sk', version: 3 }],
    },
    progress: { done: 0, total: 1 },
    ...over,
  }) as unknown as AgentEvalRun;

const input: AgentEvalCaseInput = {
  name: 'case',
  input_diff: 'diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -0,0 +1 @@\n+a\n',
  expectations: [{ kind: 'must_find', file: 'x', start_line: 1, end_line: 1 }],
  source_finding_id: 'f1',
} as AgentEvalCaseInput;

function make(repoOver: Record<string, unknown> = {}, execute = vi.fn(async () => {})) {
  const repo = {
    getDatasetVersion: vi.fn(async () => 1),
    listCases: vi.fn(async () => ({ dataset_version: 1, cases: [{ id: 'c1' } as AgentEvalCase] })),
    findCaseBySourceFinding: vi.fn(async () => null),
    insertCase: vi.fn(),
    insertQueuedRun: vi.fn(async () => ({ run: run(), created: true })),
    getRun: vi.fn(),
    ...repoOver,
  };
  const onRunError = vi.fn();
  const svc = new EvalsService({ db: {} } as never, {
    repo: repo as never,
    runner: { execute },
    onRunError,
  });
  return { svc, repo, execute, onRunError };
}

describe('EvalsService', () => {
  it('rejects an empty eval set and reports an active run as conflict', async () => {
    const empty = make({ listCases: vi.fn(async () => ({ dataset_version: 1, cases: [] })) });
    // Expected: 0 cases -> ValidationError, nothing queued.
    await expect(empty.svc.startRun('w', 'a1')).rejects.toThrow(ValidationError);
    expect(empty.repo.insertQueuedRun).not.toHaveBeenCalled();

    const active = make({
      insertQueuedRun: vi.fn(async () => ({ run: run({ id: 'act' }), created: false })),
    });
    // Expected: ConflictError carrying active_run_id.
    const err = await active.svc.startRun('w', 'a1').catch((e) => e);
    expect(err).toBeInstanceOf(ConflictError);
    expect(err.details).toEqual({ active_run_id: 'act' });
    expect(active.execute).not.toHaveBeenCalled();
  });

  it('returns the queued run (with snapshot) before the runner resolves', async () => {
    let release!: () => void;
    const execute = vi.fn(() => new Promise<void>((r) => (release = r)));
    const { svc } = make({}, execute as never);
    const result = await svc.startRun('w', 'a1');
    // Expected: queued run returned while execute is still pending, snapshot carries skill version.
    expect(result.status).toBe('queued');
    expect(result.config_snapshot.skills[0]).toMatchObject({ id: 's1', version: 3 });
    await Promise.resolve();
    expect(execute).toHaveBeenCalledWith('r1');
    release();
  });

  it('logs runner crashes through onRunError instead of rejecting startRun', async () => {
    const boom = new Error('boom');
    const { svc, onRunError } = make({}, vi.fn(async () => { throw boom; }));
    await svc.startRun('w', 'a1');
    await new Promise((r) => setTimeout(r, 0));
    // Expected: error routed to handler.
    expect(onRunError).toHaveBeenCalledWith('r1', boom);
  });

  it('rejects a duplicate source finding and unknown agents, and creates valid cases', async () => {
    const dup = make({ findCaseBySourceFinding: vi.fn(async () => ({ id: 'old' })) });
    const err = await dup.svc.createCase('w', 'a1', input).catch((e) => e);
    // Expected: ConflictError with existing_case_id.
    expect(err).toBeInstanceOf(ConflictError);
    expect(err.details).toEqual({ existing_case_id: 'old' });

    const missing = make({ getDatasetVersion: vi.fn(async () => null) });
    await expect(missing.svc.createCase('w', 'a1', input)).rejects.toThrow(NotFoundError);

    const ok = make({ insertCase: vi.fn(async () => ({ case: { id: 'n' }, dataset_version: 2 })) });
    // Expected: valid input is persisted.
    await expect(ok.svc.createCase('w', 'a1', input)).resolves.toMatchObject({ dataset_version: 2 });

    // Expected: invalid input surfaces field errors as 422.
    const bad = await ok.svc.createCase('w', 'a1', { ...input, name: ' ' }).catch((e) => e);
    expect(bad).toBeInstanceOf(ValidationError);
  });

  it('refuses to compare runs of different agents or runs without metrics', async () => {
    const m = { recall: 1 };
    const runs: Record<string, AgentEvalRun> = {
      a: run({ id: 'a', agent_id: 'a1', metrics: m as never }),
      b: run({ id: 'b', agent_id: 'a2', metrics: m as never }),
      c: run({ id: 'c', agent_id: 'a1', metrics: m as never }),
      d: run({ id: 'd', agent_id: 'a1', metrics: null }),
    };
    const { svc } = make({ getRun: vi.fn(async (_w: string, id: string) => runs[id] ?? null) });
    // Expected: different agents / missing metrics -> ValidationError; same agent ok; unknown -> NotFound.
    await expect(svc.compare('w', 'a', 'b')).rejects.toThrow(ValidationError);
    await expect(svc.compare('w', 'a', 'd')).rejects.toThrow(ValidationError);
    await expect(svc.compare('w', 'a', 'zz')).rejects.toThrow(NotFoundError);
    await expect(svc.compare('w', 'a', 'c')).resolves.toMatchObject({ a: { id: 'a' }, b: { id: 'c' } });
  });
});
