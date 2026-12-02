import { describe, it, expect } from 'vitest';
import { RunResult, type ReviewRecord, type RunSummary } from '@devdigest/shared';
import { RunQueryService } from '../src/modules/reviews/run-query.service.js';
import { NotFoundError } from '../src/platform/errors.js';
import type { RunReadStore } from '../src/modules/reviews/ports.js';

const WS = 'ws-1';

function run(over: Partial<RunSummary> & Pick<RunSummary, 'run_id'>): RunSummary {
  return {
    agent_id: 'agent-1',
    agent_name: 'Sec',
    provider: 'openai',
    model: 'gpt-4.1',
    status: 'done',
    error: null,
    duration_ms: 1200,
    tokens_in: 100,
    tokens_out: 50,
    cost_usd: 0.001,
    findings_count: 1,
    grounding: '1/1 passed',
    ran_at: '2026-12-02T10:00:00.000Z',
    score: 65,
    blockers: 1,
    ...over,
  };
}

const REVIEW: ReviewRecord = {
  id: 'review-1',
  pr_id: 'pr-1',
  agent_id: 'agent-1',
  run_id: 'run-done',
  agent_name: 'Sec',
  kind: 'review',
  verdict: 'request_changes',
  summary: 'Hardcoded secret.',
  score: 65,
  model: 'gpt-4.1',
  created_at: '2026-12-02T10:00:01.000Z',
  findings: [
    {
      id: 'f-1',
      severity: 'CRITICAL',
      category: 'security',
      title: 'Hardcoded Stripe secret key',
      file: 'src/config.ts',
      start_line: 11,
      end_line: 11,
      rationale: 'A live Stripe key is committed in source.',
      suggestion: null,
      confidence: 0.95,
      kind: 'finding',
      trifecta_components: null,
      evidence: null,
      review_id: 'review-1',
      accepted_at: null,
      dismissed_at: null,
    },
  ],
};

/** In-memory RunReadStore: runs live in workspace `ws-1`; reviews keyed by run id. */
function fakeStore(runs: RunSummary[], reviews: Record<string, ReviewRecord> = {}) {
  const reviewCalls: string[] = [];
  const store: RunReadStore = {
    getRunSummary: async (ws, id) => (ws === WS ? runs.find((r) => r.run_id === id) : undefined),
    reviewForRun: async (id) => {
      reviewCalls.push(id);
      return reviews[id];
    },
  };
  return { store, reviewCalls };
}

describe('RunQueryService.runResult', () => {
  it('returns a finished run together with its review and findings', async () => {
    const { store } = fakeStore([run({ run_id: 'run-done' })], { 'run-done': REVIEW });
    const result = await new RunQueryService({ runs: store }).runResult(WS, 'run-done');
    expect(result.run.status).toBe('done');
    expect(result.review?.id).toBe('review-1');
    expect(result.review?.findings).toHaveLength(1);
    expect(RunResult.parse(result)).toEqual(result);
  });

  it('returns review null for a running run without reading reviews', async () => {
    const { store, reviewCalls } = fakeStore([run({ run_id: 'run-live', status: 'running', score: null })]);
    const result = await new RunQueryService({ runs: store }).runResult(WS, 'run-live');
    expect(result).toEqual({ run: expect.objectContaining({ status: 'running' }), review: null });
    expect(reviewCalls).toEqual([]);
  });

  it('returns review null for a failed run, keeping its error', async () => {
    const { store } = fakeStore([run({ run_id: 'run-fail', status: 'failed', error: 'boom', score: null })]);
    const result = await new RunQueryService({ runs: store }).runResult(WS, 'run-fail');
    expect(result.review).toBeNull();
    expect(result.run.error).toBe('boom');
  });

  it('returns review null for a cancelled run even if a review row exists for it', async () => {
    const { store } = fakeStore([run({ run_id: 'run-done', status: 'cancelled', score: null })], {
      'run-done': REVIEW,
    });
    const result = await new RunQueryService({ runs: store }).runResult(WS, 'run-done');
    expect(result.run.status).toBe('cancelled');
    expect(result.review).toBeNull();
  });

  it('returns review null for a done run whose review row is missing', async () => {
    const { store } = fakeStore([run({ run_id: 'run-done' })]);
    const result = await new RunQueryService({ runs: store }).runResult(WS, 'run-done');
    expect(result.review).toBeNull();
  });

  it('throws NotFoundError for an unknown run or another workspace', async () => {
    const { store } = fakeStore([run({ run_id: 'run-done' })], { 'run-done': REVIEW });
    const service = new RunQueryService({ runs: store });
    await expect(service.runResult(WS, 'missing')).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.runResult('other-ws', 'run-done')).rejects.toBeInstanceOf(NotFoundError);
  });
});
