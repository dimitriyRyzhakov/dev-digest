import { and, asc, desc, eq, inArray, lte, sql } from 'drizzle-orm';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type { AgentEstimate, MultiAgentRunSummary } from '@devdigest/shared';
import type { MultiRunRecord } from '../ports.js';
import { rowToReviewRecord } from './review.repo.js';
import { rowToRunSummary } from './run.repo.js';

/** Estimates average this many latest successful runs of an agent. */
const ESTIMATE_RUNS = 10;

/** The history lists this many latest multi-runs of a repo. */
const HISTORY_RUNS = 20;

/** Create a multi-run and one `running` agent run per agent, all or nothing. */
export async function createMultiRun(
  db: Db,
  values: {
    workspaceId: string;
    prId: string;
    agents: { agentId: string; provider: string; model: string }[];
  },
): Promise<{ id: string; runs: { id: string; agentId: string }[] }> {
  const { workspaceId, prId, agents } = values;
  return db.transaction(async (tx) => {
    const [multi] = await tx
      .insert(t.multiAgentRuns)
      .values({ workspaceId, prId })
      .returning({ id: t.multiAgentRuns.id });
    const rows = await tx
      .insert(t.agentRuns)
      .values(
        agents.map((a) => ({
          workspaceId,
          prId,
          agentId: a.agentId,
          provider: a.provider,
          model: a.model,
          status: 'running',
          source: 'local' as const,
          multiAgentRunId: multi!.id,
        })),
      )
      .returning({ id: t.agentRuns.id, agentId: t.agentRuns.agentId });
    return { id: multi!.id, runs: rows.map((r) => ({ id: r.id, agentId: r.agentId! })) };
  });
}

/** One multi-run of a PR (the latest without `id`), with its runs and reviews. */
export async function getMultiRun(
  db: Db,
  workspaceId: string,
  prId: string,
  id?: string,
): Promise<MultiRunRecord | undefined> {
  const [row] = await db
    .select({ multi: t.multiAgentRuns, prNumber: t.pullRequests.number })
    .from(t.multiAgentRuns)
    .innerJoin(t.pullRequests, eq(t.pullRequests.id, t.multiAgentRuns.prId))
    .where(
      and(
        eq(t.multiAgentRuns.workspaceId, workspaceId),
        eq(t.multiAgentRuns.prId, prId),
        id ? eq(t.multiAgentRuns.id, id) : undefined,
      ),
    )
    .orderBy(desc(t.multiAgentRuns.ranAt), desc(t.multiAgentRuns.id))
    .limit(1);
  if (!row) return undefined;

  const runRows = await db
    .select({ run: t.agentRuns, agentName: t.agents.name })
    .from(t.agentRuns)
    .leftJoin(t.agents, eq(t.agents.id, t.agentRuns.agentId))
    .where(
      and(
        eq(t.agentRuns.workspaceId, workspaceId),
        eq(t.agentRuns.multiAgentRunId, row.multi.id),
      ),
    )
    .orderBy(asc(t.agents.name), asc(t.agentRuns.id));
  const runs = runRows.map(({ run, agentName }) => rowToRunSummary(run, agentName));

  const reviewRows = await db
    .select()
    .from(t.reviews)
    .where(
      and(
        eq(t.reviews.workspaceId, workspaceId),
        eq(t.reviews.kind, 'review'),
        inArray(t.reviews.runId, runs.map((r) => r.run_id)),
      ),
    );
  const findingRows = await db
    .select()
    .from(t.findings)
    .where(inArray(t.findings.reviewId, reviewRows.map((r) => r.id)))
    .orderBy(asc(t.findings.file), asc(t.findings.startLine), asc(t.findings.id));

  return {
    id: row.multi.id,
    pr_id: row.multi.prId,
    pr_number: row.prNumber,
    ran_at: row.multi.ranAt.toISOString(),
    runs,
    reviews: reviewRows.map((review) =>
      rowToReviewRecord(
        review,
        findingRows.filter((f) => f.reviewId === review.id),
        runs.find((r) => r.run_id === review.runId)?.agent_name ?? null,
      ),
    ),
  };
}

/** The repo's latest multi-runs, newest first. One whose agent runs were all deleted is left out. */
export async function listMultiRuns(
  db: Db,
  workspaceId: string,
  repoId: string,
): Promise<MultiAgentRunSummary[]> {
  const rows = await db
    .select({
      id: t.multiAgentRuns.id,
      prNumber: t.pullRequests.number,
      prTitle: t.pullRequests.title,
      ranAt: t.multiAgentRuns.ranAt,
      agents: sql<number>`count(*)::int`,
      running: sql<number>`(count(*) filter (where ${t.agentRuns.status} = 'running'))::int`,
      done: sql<number>`(count(*) filter (where ${t.agentRuns.status} = 'done'))::int`,
      costUsd: sql<number | null>`sum(${t.agentRuns.costUsd})`,
    })
    .from(t.multiAgentRuns)
    .innerJoin(t.pullRequests, eq(t.pullRequests.id, t.multiAgentRuns.prId))
    .innerJoin(t.agentRuns, eq(t.agentRuns.multiAgentRunId, t.multiAgentRuns.id))
    .where(and(eq(t.multiAgentRuns.workspaceId, workspaceId), eq(t.pullRequests.repoId, repoId)))
    .groupBy(t.multiAgentRuns.id, t.pullRequests.id)
    .orderBy(desc(t.multiAgentRuns.ranAt), desc(t.multiAgentRuns.id))
    .limit(HISTORY_RUNS);
  return rows.map((row) => ({
    id: row.id,
    pr_number: row.prNumber,
    pr_title: row.prTitle,
    ran_at: row.ranAt.toISOString(),
    agent_count: row.agents,
    status: row.running > 0 ? 'running' : row.done === row.agents ? 'done' : 'incomplete',
    total_cost_usd: row.costUsd,
  }));
}

/** Average time and known cost of every agent's latest successful runs on its current model. */
export async function agentEstimates(db: Db, workspaceId: string): Promise<AgentEstimate[]> {
  const ranked = db
    .select({
      agentId: t.agentRuns.agentId,
      durationMs: t.agentRuns.durationMs,
      costUsd: t.agentRuns.costUsd,
      rank: sql<number>`row_number() over (partition by ${t.agentRuns.agentId} order by ${t.agentRuns.ranAt} desc, ${t.agentRuns.id} desc)`.as(
        'rank',
      ),
    })
    .from(t.agentRuns)
    .innerJoin(
      t.agents,
      and(
        eq(t.agents.id, t.agentRuns.agentId),
        eq(t.agents.provider, t.agentRuns.provider),
        eq(t.agents.model, t.agentRuns.model),
      ),
    )
    .where(and(eq(t.agentRuns.workspaceId, workspaceId), eq(t.agentRuns.status, 'done')))
    .as('ranked');

  // `avg(int)` is numeric, which postgres.js returns as a string → cast to float8.
  return db
    .select({
      agent_id: t.agents.id,
      runs: sql<number>`count(${ranked.agentId})::int`,
      avg_duration_ms: sql<number | null>`avg(${ranked.durationMs})::float8`,
      avg_cost_usd: sql<number | null>`avg(${ranked.costUsd})::float8`,
    })
    .from(t.agents)
    .leftJoin(ranked, and(eq(ranked.agentId, t.agents.id), lte(ranked.rank, ESTIMATE_RUNS)))
    .where(eq(t.agents.workspaceId, workspaceId))
    .groupBy(t.agents.id);
}
