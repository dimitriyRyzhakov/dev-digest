import type {
  AgentColumn,
  AgentEstimate,
  MultiAgentRun,
  MultiAgentRunResponse,
  MultiAgentRunSummary,
  RunSummary,
} from '@devdigest/shared';
import { NotFoundError } from '../../platform/errors.js';
import { buildLocationGroups } from './domain.js';
import type { MultiAgentQueryDeps, MultiRunRecord } from './ports.js';

/**
 * Multi-run reads (M7): `GET /pulls/:id/multi-agent`,
 * `GET /repos/:id/multi-agent-runs` and `GET /agents/run-estimates`. Stored data only: no model and no GitHub calls.
 */
export class MultiAgentQueryService {
  constructor(private deps: MultiAgentQueryDeps) {}

  /** The named multi-run, or the PR's latest one (`run: null` when there is none). */
  async get(workspaceId: string, prId: string, runId?: string): Promise<MultiAgentRunResponse> {
    const { runs } = this.deps;
    if (!(await runs.getPull(workspaceId, prId))) throw new NotFoundError('Pull request not found');
    const record = await runs.getMultiRun(workspaceId, prId, runId);
    if (!record && runId) throw new NotFoundError('Multi-agent run not found');
    return { run: record ? toMultiAgentRun(record) : null };
  }

  /** History of a repo's multi-runs; empty for a repo of another workspace. */
  async history(workspaceId: string, repoId: string): Promise<MultiAgentRunSummary[]> {
    return this.deps.runs.listMultiRuns(workspaceId, repoId);
  }

  async estimates(workspaceId: string): Promise<AgentEstimate[]> {
    return this.deps.runs.agentEstimates(workspaceId);
  }
}

function toMultiAgentRun(record: MultiRunRecord): MultiAgentRun {
  const columns = record.runs.map((run) => toColumn(run, record));
  const costs = columns.flatMap((c) => (c.cost_usd === null ? [] : [c.cost_usd]));
  return {
    id: record.id,
    pr_id: record.pr_id,
    pr_number: record.pr_number,
    ran_at: record.ran_at,
    agent_count: columns.length,
    // Agents run at the same time, so the slowest one is the total.
    total_duration_ms: Math.max(0, ...columns.map((c) => c.duration_ms ?? 0)),
    total_cost_usd: costs.length > 0 ? costs.reduce((sum, c) => sum + c, 0) : null,
    columns,
    conflicts: buildLocationGroups(columns),
  };
}

function toColumn(run: RunSummary, record: MultiRunRecord): AgentColumn {
  const status = toStatus(run.status);
  // The review is stored just before the run is marked done; show both together.
  const review = status === 'done' ? record.reviews.find((r) => r.run_id === run.run_id) : undefined;
  return {
    run_id: run.run_id,
    agent_id: run.agent_id,
    agent_name: run.agent_name,
    provider: run.provider,
    model: run.model,
    status,
    error: run.error ?? null,
    verdict: review?.verdict ?? null,
    score: run.score ?? null,
    summary: review?.summary ?? null,
    duration_ms: run.duration_ms,
    cost_usd: run.cost_usd ?? null,
    findings: review?.findings ?? [],
  };
}

function toStatus(status: string | null): AgentColumn['status'] {
  return status === 'done' || status === 'running' || status === 'cancelled' ? status : 'failed';
}
