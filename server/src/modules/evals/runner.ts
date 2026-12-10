import { reviewPullRequest, type PromptSkill } from '@devdigest/reviewer-core';
import type {
  AgentEvalCaseMeta,
  AgentEvalCaseResult,
  AgentEvalMetrics,
  AgentEvalRunStatus,
  EvalExpectation,
  LLMProvider,
} from '@devdigest/shared';
import { parseUnifiedDiff } from '../../adapters/git/diff-parser.js';
import { TimeoutError, withTimeout } from '../../platform/resilience.js';
import { aggregateRun, scoreCase, type AggregateCaseInput } from './scoring.js';

/**
 * Eval runner (application layer). Executes a run against its FROZEN snapshot
 * (config + cases captured at run creation, AC-15) and reports through an
 * injected `EvalRunStore`. It never writes reviews / findings / agent_runs /
 * traces / memory (AC-23): the only write surface is the store interface.
 * It builds no prompt text itself — reviewer-core wraps the PR description
 * diff and skills exactly as it does for a review run.
 */

/** Trusted task framing line for eval reviews (no PR identifiers exist). */
export const EVAL_TASK_LINE = 'Review the following pull request diff.';
export const EVAL_CASE_TIMEOUT_MS = 120_000;
export const EVAL_TIMEOUT_ERROR = 'timeout';

export interface EvalSnapshotCase {
  id: string;
  name: string;
  input_diff: string;
  input_meta?: AgentEvalCaseMeta | null;
  expectations: EvalExpectation[];
}

export interface EvalSnapshotSkill {
  id: string;
  name: string;
  version: number;
  /** Absent on runs recorded before descriptions were snapshotted. */
  description?: string;
  body: string;
}

/** Everything the runner needs, frozen when the run was created. */
export interface EvalRunSnapshot {
  runId: string;
  provider: string;
  model: string;
  systemPrompt: string;
  strategy: 'auto' | 'single-pass' | 'map-reduce';
  /** Enabled skills in the user-set order. */
  skills: EvalSnapshotSkill[];
  cases: EvalSnapshotCase[];
}

export interface EvalRunFinal {
  status: Extract<AgentEvalRunStatus, 'completed' | 'completed_with_errors' | 'failed'>;
  failure_reason?: string;
  /** Absent when the run failed (AC-21). */
  metrics?: AgentEvalMetrics;
  cost_usd?: number | null;
  duration_ms: number;
}

/** The runner's only persistence surface. */
export interface EvalRunStore {
  loadSnapshot(runId: string): Promise<EvalRunSnapshot | null>;
  setStatus(runId: string, status: Extract<AgentEvalRunStatus, 'running'>): Promise<void>;
  recordCaseResult(runId: string, result: AgentEvalCaseResult): Promise<void>;
  bumpProgress(runId: string, done: number, total: number): Promise<void>;
  finalize(runId: string, final: EvalRunFinal): Promise<void>;
}

export type EvalLlmResolver = (provider: string) => Promise<LLMProvider>;

export interface EvalRunnerOptions {
  /** Injectable scoring (default `scoreCase`); lets tests prove scoring is model-free. */
  score?: typeof scoreCase;
  caseTimeoutMs?: number;
  now?: () => number;
}

function describeError(err: unknown): string {
  if (err instanceof TimeoutError) return EVAL_TIMEOUT_ERROR;
  return err instanceof Error ? err.message : String(err);
}

function prDescriptionOf(meta: AgentEvalCaseMeta | null | undefined): string | undefined {
  const parts = [meta?.title, meta?.body].filter((p): p is string => !!p && p.trim().length > 0);
  return parts.length > 0 ? parts.join('\n\n') : undefined;
}

export class EvalRunner {
  private readonly score: typeof scoreCase;
  private readonly caseTimeoutMs: number;
  private readonly now: () => number;

  constructor(
    private readonly store: EvalRunStore,
    private readonly resolveLlm: EvalLlmResolver,
    opts: EvalRunnerOptions = {},
  ) {
    this.score = opts.score ?? scoreCase;
    this.caseTimeoutMs = opts.caseTimeoutMs ?? EVAL_CASE_TIMEOUT_MS;
    this.now = opts.now ?? Date.now;
  }

  /** Runs every snapshot case sequentially and finalizes the run. */
  async execute(runId: string): Promise<void> {
    const start = this.now();
    const fail = (reason: string) =>
      this.store.finalize(runId, {
        status: 'failed',
        failure_reason: reason,
        duration_ms: this.now() - start,
      });

    const snapshot = await this.store.loadSnapshot(runId);
    if (!snapshot) return fail('run snapshot not found');

    let llm: LLMProvider;
    try {
      llm = await this.resolveLlm(snapshot.provider);
    } catch (err) {
      return fail(`LLM provider unavailable: ${describeError(err)}`);
    }

    await this.store.setStatus(runId, 'running');

    const skills: PromptSkill[] = snapshot.skills.map((s) => ({
      name: s.name,
      description: s.description ?? '',
      body: s.body,
    }));
    const total = snapshot.cases.length;
    const aggregate: AggregateCaseInput[] = [];

    for (const [index, c] of snapshot.cases.entries()) {
      const { result, input } = await this.runCase(snapshot, c, llm, skills);
      aggregate.push(input);
      await this.store.recordCaseResult(runId, result);
      await this.store.bumpProgress(runId, index + 1, total);
    }

    const duration_ms = this.now() - start;
    const erroredCount = aggregate.filter((a) => a.errored).length;
    if (total === 0) return fail('run has no cases');
    if (erroredCount === total) return fail('all cases errored');

    const { metrics, cost_usd } = aggregateRun(aggregate);
    await this.store.finalize(runId, {
      status: erroredCount > 0 ? 'completed_with_errors' : 'completed',
      metrics,
      cost_usd,
      duration_ms,
    });
  }

  private async runCase(
    snap: EvalRunSnapshot,
    c: EvalSnapshotCase,
    llm: LLMProvider,
    skills: PromptSkill[],
  ): Promise<{ result: AgentEvalCaseResult; input: AggregateCaseInput }> {
    const started = this.now();
    const base = { case_id: c.id, case_name: c.name };
    try {
      const prDescription = prDescriptionOf(c.input_meta);
      const outcome = await withTimeout(
        reviewPullRequest({
          systemPrompt: snap.systemPrompt,
          model: snap.model,
          strategy: snap.strategy,
          diff: parseUnifiedDiff(c.input_diff),
          llm,
          task: EVAL_TASK_LINE,
          ...(skills.length > 0 ? { skills } : {}),
          ...(prDescription ? { prDescription } : {}),
        }),
        this.caseTimeoutMs,
      );
      const grounded = outcome.review.findings;
      const score = this.score(c.expectations, grounded, outcome.dropped);
      return {
        input: { score, errored: false, cost_usd: outcome.costUsd },
        result: {
          ...base,
          outcome: score.outcome,
          matched: score.matched,
          missed: score.missed,
          violated: score.violated,
          findings: grounded,
          dropped: outcome.dropped,
          tokens_in: outcome.tokensIn,
          tokens_out: outcome.tokensOut,
          cost_usd: outcome.costUsd,
          duration_ms: this.now() - started,
        },
      };
    } catch (err) {
      const error = describeError(err);
      return {
        input: { score: null, errored: true },
        result: {
          ...base,
          outcome: 'errored',
          error,
          matched: [],
          missed: [],
          violated: [],
          findings: [],
          dropped: [],
          duration_ms: this.now() - started,
        },
      };
    }
  }
}
