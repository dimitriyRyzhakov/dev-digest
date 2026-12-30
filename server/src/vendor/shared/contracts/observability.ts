import { z } from 'zod';
import { Severity } from './findings.js';
import { FindingRecord } from './review-api.js';

/**
 * A5 — Observability / Multi-agent contracts (L07).
 *
 * These are NEW contracts (A5 owns this file; the barrel re-exports it). They
 * sit alongside A2's `review-api.ts`:
 *   - MultiAgentRun        the response of POST /pulls/:id/multi-agent-run
 *   - AgentColumn          one agent's column in the multi-agent view
 *   - Conflict / ConflictTake  findings about one place, one take per agent
 *   - AgentEstimate        average time and cost of an agent (GET /agents/run-estimates)
 *   - AgentStats           per-agent quality aggregates (GET /agents/:id/stats)
 *   - CuratorResult        the cross-session memory curator outcome
 *
 * The single-document run trace itself stays in `contracts/trace.ts` (RunTrace).
 */

// ---------------------------------------------------------------------------
// Multi-Agent Review
// ---------------------------------------------------------------------------

/** At most this many distinct agents run in one multi-run. */
export const MAX_MULTI_AGENTS = 5;

/** Body of POST /pulls/:id/multi-agent-run. Duplicate ids count once. */
export const MultiAgentRunRequest = z.object({
  agent_ids: z.array(z.string().uuid().toLowerCase()).refine(
    (ids) => {
      const distinct = new Set(ids).size;
      return distinct >= 1 && distinct <= MAX_MULTI_AGENTS;
    },
    { message: `Provide 1 to ${MAX_MULTI_AGENTS} distinct agents` },
  ),
});
export type MultiAgentRunRequest = z.infer<typeof MultiAgentRunRequest>;

/** One agent's result column in the multi-agent review. */
export const AgentColumn = z.object({
  run_id: z.string(),
  /** Null (with `agent_name`) when the agent was deleted after the run. */
  agent_id: z.string().nullable(),
  agent_name: z.string().nullable(),
  provider: z.string().nullable(),
  model: z.string().nullable(),
  status: z.enum(['done', 'failed', 'running', 'cancelled']),
  /** Failure reason / cancellation note; null otherwise. */
  error: z.string().nullable(),
  verdict: z.string().nullable(),
  score: z.number().int().nullable(),
  summary: z.string().nullable(),
  duration_ms: z.number().int().nullable(),
  cost_usd: z.number().nullable(),
  findings: z.array(FindingRecord),
});
export type AgentColumn = z.infer<typeof AgentColumn>;

/** One agent's stance on a location group. */
export const ConflictTake = z.object({
  run_id: z.string(),
  agent_id: z.string().nullable(),
  persona: z.string().nullable(),
  /** The agent's highest severity in the group; 'ignored' when it finished
   *  without a finding there; else the status of its unfinished run. */
  verdict: z.union([Severity, z.enum(['ignored', 'running', 'failed', 'cancelled'])]),
  /** Title of the finding behind the verdict; null when there is none. */
  note: z.string().nullable(),
});
export type ConflictTake = z.infer<typeof ConflictTake>;

/**
 * A location group = findings of one multi-run about the same place in the
 * code, with one take per agent. EVERY group is listed, also those where all
 * agents agree. Computed from persisted findings; not stored.
 */
export const Conflict = z.object({
  file: z.string(),
  line: z.number().int(),
  title: z.string(),
  takes: z.array(ConflictTake),
});
export type Conflict = z.infer<typeof Conflict>;

/** One multi-run. Response of POST /pulls/:id/multi-agent-run. */
export const MultiAgentRun = z.object({
  id: z.string(),
  pr_id: z.string(),
  pr_number: z.number().int().nullish(),
  ran_at: z.string(),
  agent_count: z.number().int(),
  total_duration_ms: z.number().int(),
  total_cost_usd: z.number().nullable(),
  columns: z.array(AgentColumn),
  conflicts: z.array(Conflict),
});
export type MultiAgentRun = z.infer<typeof MultiAgentRun>;

/** Response of GET /pulls/:id/multi-agent; `run` is null when the PR has no multi-run yet. */
export const MultiAgentRunResponse = z.object({ run: MultiAgentRun.nullable() });
export type MultiAgentRunResponse = z.infer<typeof MultiAgentRunResponse>;

/** One item of GET /repos/:id/multi-agent-runs, the history on Configure run. */
export const MultiAgentRunSummary = z.object({
  id: z.string(),
  pr_number: z.number().int(),
  pr_title: z.string(),
  ran_at: z.string(),
  agent_count: z.number().int(),
  /** `incomplete`: nothing runs any more, but some agent failed or was cancelled. */
  status: z.enum(['running', 'done', 'incomplete']),
  /** Sum of the known costs; null when none is known. */
  total_cost_usd: z.number().nullable(),
});
export type MultiAgentRunSummary = z.infer<typeof MultiAgentRunSummary>;

/**
 * One item of GET /agents/run-estimates: averages over the agent's latest
 * successful runs on its current provider and model. Null = no data.
 */
export const AgentEstimate = z.object({
  agent_id: z.string(),
  /** How many runs the averages are based on. */
  runs: z.number().int(),
  avg_duration_ms: z.number().nullable(),
  avg_cost_usd: z.number().nullable(),
});
export type AgentEstimate = z.infer<typeof AgentEstimate>;

// ---------------------------------------------------------------------------
// Per-agent Stats (GET /agents/:id/stats)
// ---------------------------------------------------------------------------

/** A single (date, value) point for a sparkline/trend. */
export const StatPoint = z.object({ label: z.string(), value: z.number() });
export type StatPoint = z.infer<typeof StatPoint>;

export const AgentStats = z.object({
  agent_id: z.string(),
  agent_name: z.string(),
  runs: z.number().int(),
  findings_total: z.number().int(),
  /** accept-rate is the headline quality signal. 0..1 over acted findings. */
  accepted: z.number().int(),
  dismissed: z.number().int(),
  pending: z.number().int(),
  accept_rate: z.number().nullable(),
  dismiss_rate: z.number().nullable(),
  avg_findings_per_run: z.number().nullable(),
  total_cost_usd: z.number().nullable(),
  avg_cost_usd: z.number().nullable(),
  avg_latency_ms: z.number().nullable(),
  findings_by_severity: z.object({
    CRITICAL: z.number().int(),
    WARNING: z.number().int(),
    SUGGESTION: z.number().int(),
  }),
  /** recent runs for a small trend chart (oldest→newest). */
  trend: z.array(StatPoint),
});
export type AgentStats = z.infer<typeof AgentStats>;

// ---------------------------------------------------------------------------
// Cross-session memory curator
// ---------------------------------------------------------------------------

/** A merge the curator performed (or would perform in dry-run). */
export const CuratorMerge = z.object({
  kept_id: z.string(),
  merged_ids: z.array(z.string()),
  content: z.string(),
  similarity: z.number(),
});
export type CuratorMerge = z.infer<typeof CuratorMerge>;

export const CuratorResult = z.object({
  scanned: z.number().int(),
  merges: z.array(CuratorMerge),
  removed: z.number().int(),
  dry_run: z.boolean(),
});
export type CuratorResult = z.infer<typeof CuratorResult>;
