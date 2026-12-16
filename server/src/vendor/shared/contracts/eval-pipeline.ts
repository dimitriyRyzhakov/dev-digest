import { z } from 'zod';

/**
 * Agent eval pipeline contracts (L06). Imports ONLY `zod` so the server and
 * client copies can stay byte-identical (checked with `cmp`). Names use the
 * `AgentEval*` / `EvalExpectation*` prefix to avoid collisions with the older
 * `EvalCase` / `EvalRun` shapes in `knowledge.ts` and `eval-ci.ts`.
 */

export const EVAL_MAX_DIFF_BYTES = 1_048_576;
export const EVAL_MAX_EXPECTATIONS = 50;

// ---- Expectations ---------------------------------------------------------

export const EvalExpectationKind = z.enum(['must_find', 'must_not_flag']);
export type EvalExpectationKind = z.infer<typeof EvalExpectationKind>;

export const EvalExpectation = z
  .object({
    kind: EvalExpectationKind,
    file: z.string().min(1),
    start_line: z.number().int().min(1),
    end_line: z.number().int().min(1),
    title: z.string().nullish(),
    severity: z.string().nullish(),
    category: z.string().nullish(),
  })
  .refine((e) => e.start_line <= e.end_line, {
    message: 'start_line must be <= end_line',
    path: ['end_line'],
  });
export type EvalExpectation = z.infer<typeof EvalExpectation>;

// ---- Cases ----------------------------------------------------------------

export const EvalCaseOutcome = z.enum(['passed', 'failed', 'errored', 'never_run']);
export type EvalCaseOutcome = z.infer<typeof EvalCaseOutcome>;

export const AgentEvalCaseMeta = z.object({
  title: z.string().nullish(),
  body: z.string().nullish(),
});
export type AgentEvalCaseMeta = z.infer<typeof AgentEvalCaseMeta>;

/** Client -> server. Strict: ids, versions and timestamps are server-assigned. */
export const AgentEvalCaseInput = z
  .object({
    name: z.string().min(1),
    input_diff: z.string().min(1),
    input_meta: AgentEvalCaseMeta.nullish(),
    expectations: z.array(EvalExpectation).min(1).max(EVAL_MAX_EXPECTATIONS),
    notes: z.string().nullish(),
    source_finding_id: z.string().nullish(),
  })
  .strict();
export type AgentEvalCaseInput = z.infer<typeof AgentEvalCaseInput>;

export const AgentEvalCase = z.object({
  id: z.string(),
  agent_id: z.string(),
  name: z.string(),
  input_diff: z.string(),
  input_meta: AgentEvalCaseMeta.nullish(),
  expectations: z.array(EvalExpectation),
  notes: z.string().nullish(),
  source_finding_id: z.string().nullish(),
  source_link: z
    .object({ repo_id: z.string(), pr_number: z.number().int() })
    .nullish(),
  created_at: z.string(),
  updated_at: z.string(),
  last_outcome: EvalCaseOutcome.nullish(),
});
export type AgentEvalCase = z.infer<typeof AgentEvalCase>;

export const AgentEvalCaseList = z.object({
  dataset_version: z.number().int(),
  cases: z.array(AgentEvalCase),
});
export type AgentEvalCaseList = z.infer<typeof AgentEvalCaseList>;

/** Server -> client: a prefilled case input built from a finding. */
export const AgentEvalCaseDraft = z.object({
  agent_id: z.string().nullish(),
  existing_case_id: z.string().nullish(),
  name: z.string(),
  input_diff: z.string(),
  input_meta: AgentEvalCaseMeta.nullish(),
  expectations: z.array(EvalExpectation),
  notes: z.string().nullish(),
  source_finding_id: z.string().nullish(),
});
export type AgentEvalCaseDraft = z.infer<typeof AgentEvalCaseDraft>;

// ---- Runs -----------------------------------------------------------------

export const AgentEvalRunStatus = z.enum([
  'queued',
  'running',
  'completed',
  'completed_with_errors',
  'failed',
]);
export type AgentEvalRunStatus = z.infer<typeof AgentEvalRunStatus>;

export const AgentEvalConfigSnapshot = z.object({
  provider: z.string(),
  model: z.string(),
  system_prompt: z.string(),
  strategy: z.string(),
  skills: z.array(z.object({ id: z.string(), name: z.string(), version: z.number().int() })),
});
export type AgentEvalConfigSnapshot = z.infer<typeof AgentEvalConfigSnapshot>;

/** Optional metric = not applicable (zero denominator). */
export const AgentEvalMetrics = z.object({
  recall: z.number().nullish(),
  precision: z.number().nullish(),
  grounding_pass_rate: z.number().nullish(),
  invalid_citations: z.number().int(),
  unlabeled: z.number().int(),
  cases_passed: z.number().int(),
  cases_scored: z.number().int(),
  cases_errored: z.number().int(),
});
export type AgentEvalMetrics = z.infer<typeof AgentEvalMetrics>;

export const AgentEvalRun = z.object({
  id: z.string(),
  agent_id: z.string(),
  status: AgentEvalRunStatus,
  failure_reason: z.string().nullish(),
  started_at: z.string(),
  finished_at: z.string().nullish(),
  dataset_version: z.number().int(),
  config_version: z.number().int(),
  config_snapshot: AgentEvalConfigSnapshot,
  progress: z.object({ done: z.number().int(), total: z.number().int() }),
  metrics: AgentEvalMetrics.nullish(),
  cost_usd: z.number().nullish(),
  duration_ms: z.number().nullish(),
});
export type AgentEvalRun = z.infer<typeof AgentEvalRun>;

const AgentEvalFinding = z
  .object({
    file: z.string(),
    start_line: z.number().int(),
    end_line: z.number().int(),
    title: z.string().nullish(),
    severity: z.string().nullish(),
    category: z.string().nullish(),
  })
  .passthrough();

export const AgentEvalCaseResult = z.object({
  case_id: z.string(),
  case_name: z.string(),
  outcome: EvalCaseOutcome,
  error: z.string().nullish(),
  matched: z.array(EvalExpectation),
  missed: z.array(EvalExpectation),
  violated: z.array(EvalExpectation),
  findings: z.array(AgentEvalFinding),
  dropped: z.array(z.object({ finding: AgentEvalFinding, reason: z.string() })),
  tokens_in: z.number().int().nullish(),
  tokens_out: z.number().int().nullish(),
  cost_usd: z.number().nullish(),
  duration_ms: z.number().nullish(),
});
export type AgentEvalCaseResult = z.infer<typeof AgentEvalCaseResult>;

export const AgentEvalRunDetail = z.object({
  run: AgentEvalRun,
  results: z.array(AgentEvalCaseResult),
});
export type AgentEvalRunDetail = z.infer<typeof AgentEvalRunDetail>;

export const AgentEvalComparison = z.object({
  a: AgentEvalRun,
  b: AgentEvalRun,
});
export type AgentEvalComparison = z.infer<typeof AgentEvalComparison>;

// ---- Dashboard ------------------------------------------------------------

export const AgentEvalTrendPoint = z.object({
  run_id: z.string(),
  started_at: z.string(),
  recall: z.number().nullish(),
  precision: z.number().nullish(),
  grounding_pass_rate: z.number().nullish(),
});
export type AgentEvalTrendPoint = z.infer<typeof AgentEvalTrendPoint>;

export const AgentEvalDashboard = z.object({
  agents: z.array(
    z.object({
      agent_id: z.string(),
      name: z.string(),
      model: z.string(),
      latest_run: AgentEvalRun.nullish(),
      trend: z.array(AgentEvalTrendPoint),
    }),
  ),
  recent_runs: z.array(AgentEvalRun.extend({ agent_name: z.string().nullish() })),
});
export type AgentEvalDashboard = z.infer<typeof AgentEvalDashboard>;
