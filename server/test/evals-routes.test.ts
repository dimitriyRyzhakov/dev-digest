// Covers: eval routes HTTP mapping (status codes, validation, bodyLimit) with a faked service.
import { describe, it, expect, vi, beforeEach, afterAll, beforeAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { ConflictError, NotFoundError, ValidationError } from '../src/platform/errors.js';

const svc = vi.hoisted(() => ({
  reapInterrupted: vi.fn(),
  listCases: vi.fn(),
  getCase: vi.fn(),
  createCase: vi.fn(),
  updateCase: vi.fn(),
  deleteCase: vi.fn(),
  draftFromFinding: vi.fn(),
  startRun: vi.fn(),
  listRuns: vi.fn(),
  getRun: vi.fn(),
  compare: vi.fn(),
  dashboard: vi.fn(),
}));

vi.mock('../src/modules/evals/service.js', () => ({
  EvalsService: class {
    constructor() {
      return svc;
    }
  },
}));
vi.mock('../src/modules/_shared/context.js', () => ({
  getContext: async () => ({ workspaceId: 'ws-1', userId: 'u-1' }),
}));

import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';

const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
const A = '11111111-1111-4111-8111-111111111111';
const C = '22222222-2222-4222-8222-222222222222';
const now = '2026-01-01T00:00:00.000Z';
const caseRow = {
  id: C,
  agent_id: A,
  name: 'n',
  input_diff: 'd',
  expectations: [{ kind: 'must_find', file: 'a.ts', start_line: 1, end_line: 1 }],
  created_at: now,
  updated_at: now,
};
const validBody = { name: 'n', input_diff: 'd', expectations: [{ kind: 'must_find', file: 'a.ts', start_line: 1, end_line: 1 }] };

let app: FastifyInstance;
beforeAll(async () => {
  svc.reapInterrupted.mockRejectedValue(new Error('no db'));
  app = await buildApp({ config });
});
afterAll(() => app.close());
beforeEach(() => {
  for (const [k, f] of Object.entries(svc)) if (k !== 'reapInterrupted') f.mockReset();
});

describe('eval routes', () => {
  it('boots even when the reaper fails (non-fatal)', async () => {
    // Expected: buildApp resolved above despite reapInterrupted rejecting.
    expect(svc.reapInterrupted).toHaveBeenCalled();
  });

  it('maps create -> 201, duplicate -> 409, invalid input -> 422', async () => {
    svc.createCase.mockResolvedValueOnce({ case: caseRow, dataset_version: 1 });
    const ok = await app.inject({ method: 'POST', url: `/agents/${A}/eval-cases`, payload: validBody });
    // Expected: created, body is the bare case.
    expect(ok.statusCode).toBe(201);
    expect(ok.json().id).toBe(C);

    svc.createCase.mockRejectedValueOnce(new ConflictError('dup', { existing_case_id: C }));
    const dup = await app.inject({ method: 'POST', url: `/agents/${A}/eval-cases`, payload: validBody });
    // Expected: conflict carrying existing_case_id.
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.details.existing_case_id).toBe(C);

    const extra = await app.inject({
      method: 'POST',
      url: `/agents/${A}/eval-cases`,
      payload: { ...validBody, dataset_version: 9 },
    });
    // Expected: strict body rejects unknown keys before the service is called.
    expect(extra.statusCode).toBe(422);
    expect(svc.createCase).toHaveBeenCalledTimes(2);

    const badId = await app.inject({ method: 'GET', url: '/agents/not-a-uuid/eval-cases' });
    // Expected: bad uuid param -> 422.
    expect(badId.statusCode).toBe(422);
  });

  it('requires agent_id on /eval-cases/:id and maps 404', async () => {
    const missing = await app.inject({ method: 'GET', url: `/eval-cases/${C}` });
    // Expected: agent_id query is required.
    expect(missing.statusCode).toBe(422);
    const del = await app.inject({ method: 'DELETE', url: `/eval-cases/${C}` });
    expect(del.statusCode).toBe(422);

    svc.getCase.mockRejectedValueOnce(new NotFoundError('Eval case not found'));
    const nf = await app.inject({ method: 'GET', url: `/eval-cases/${C}?agent_id=${A}` });
    // Expected: service NotFoundError -> 404.
    expect(nf.statusCode).toBe(404);

    svc.updateCase.mockResolvedValueOnce({ case: caseRow, dataset_version: 2 });
    const put = await app.inject({
      method: 'PUT',
      url: `/eval-cases/${C}?agent_id=${A}`,
      payload: validBody,
    });
    expect(put.statusCode).toBe(200);
    expect(svc.updateCase).toHaveBeenCalledWith('ws-1', A, C, validBody);

    svc.deleteCase.mockResolvedValueOnce({ dataset_version: 3 });
    const ok = await app.inject({ method: 'DELETE', url: `/eval-cases/${C}?agent_id=${A}` });
    expect(ok.json()).toEqual({ dataset_version: 3 });
  });

  it('enforces the 2 MiB body limit on case routes only', async () => {
    const big = { ...validBody, input_diff: 'x'.repeat(2_200_000) };
    const post = await app.inject({ method: 'POST', url: `/agents/${A}/eval-cases`, payload: big });
    // Expected: 413 payload too large, service untouched.
    expect(post.statusCode).toBe(413);
    const put = await app.inject({ method: 'PUT', url: `/eval-cases/${C}?agent_id=${A}`, payload: big });
    expect(put.statusCode).toBe(413);
    expect(svc.createCase).not.toHaveBeenCalled();
    expect(svc.updateCase).not.toHaveBeenCalled();
  });

  it('maps run start -> 202, active -> 409, empty set -> 422', async () => {
    const run = {
      id: C,
      agent_id: A,
      status: 'queued',
      started_at: now,
      dataset_version: 1,
      config_version: 1,
      config_snapshot: { provider: 'openai', model: 'm', system_prompt: 'p', strategy: 's', skills: [] },
      progress: { done: 0, total: 1 },
    };
    svc.startRun.mockResolvedValueOnce(run);
    const ok = await app.inject({ method: 'POST', url: `/agents/${A}/eval-runs` });
    // Expected: accepted.
    expect(ok.statusCode).toBe(202);

    svc.startRun.mockRejectedValueOnce(new ConflictError('active', { active_run_id: C }));
    const busy = await app.inject({ method: 'POST', url: `/agents/${A}/eval-runs` });
    expect(busy.statusCode).toBe(409);
    expect(busy.json().error.details.active_run_id).toBe(C);

    svc.startRun.mockRejectedValueOnce(new ValidationError('eval set is empty'));
    const empty = await app.inject({ method: 'POST', url: `/agents/${A}/eval-runs` });
    expect(empty.statusCode).toBe(422);
  });

  it('validates list limit, compare query and draft errors', async () => {
    svc.listRuns.mockResolvedValue([]);
    const tooMany = await app.inject({ method: 'GET', url: `/agents/${A}/eval-runs?limit=500` });
    // Expected: limit capped at 200.
    expect(tooMany.statusCode).toBe(422);
    const okList = await app.inject({ method: 'GET', url: `/agents/${A}/eval-runs?limit=5` });
    expect(okList.statusCode).toBe(200);
    expect(svc.listRuns).toHaveBeenCalledWith('ws-1', A, 5);

    const noQuery = await app.inject({ method: 'GET', url: '/eval-runs/compare' });
    // Expected: a and b are required; "compare" is not captured as an :id.
    expect(noQuery.statusCode).toBe(422);

    svc.draftFromFinding.mockRejectedValueOnce(new ValidationError('untriaged'));
    const draft = await app.inject({ method: 'GET', url: `/findings/${C}/eval-draft` });
    expect(draft.statusCode).toBe(422);
    expect(svc.draftFromFinding).toHaveBeenCalledWith('ws-1', C, undefined);
  });
});
