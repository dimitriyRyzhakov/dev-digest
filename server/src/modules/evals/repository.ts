import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type {
  AgentEvalCase,
  AgentEvalCaseInput,
  AgentEvalCaseList,
  AgentEvalCaseMeta,
  AgentEvalCaseResult,
  AgentEvalConfigSnapshot,
  AgentEvalDashboard,
  AgentEvalMetrics,
  AgentEvalRun,
  AgentEvalRunDetail,
  AgentEvalRunStatus,
  EvalCaseOutcome,
  EvalExpectation,
} from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { ConflictError, NotFoundError } from '../../platform/errors.js';
import type {
  EvalRunFinal,
  EvalRunSnapshot,
  EvalRunStore,
  EvalSnapshotCase,
  EvalSnapshotSkill,
} from './runner.js';

/**
 * Evals data-access (infrastructure). Everything is workspace-scoped. Drizzle
 * `$inferSelect` rows never leave this file: every method returns contract DTOs
 * or small plain interfaces. Also implements `EvalRunStore` for the runner.
 */

const COMPLETED_STATUSES = ['completed', 'completed_with_errors'] as const;
const ACTIVE_STATUSES = ['queued', 'running'] as const;
export const INTERRUPTED_REASON = 'interrupted';
const DASHBOARD_TREND_RUNS = 10;
const DASHBOARD_RECENT_RUNS = 10;

/** Internal frozen engine inputs (never returned by list endpoints). */
interface EngineSnapshot {
  system_prompt: string;
  strategy: 'auto' | 'single-pass' | 'map-reduce';
  skills: EvalSnapshotSkill[];
}

export interface EvalFindingContext {
  finding: {
    id: string;
    file: string;
    startLine: number;
    endLine: number;
    severity: string;
    category: string;
    title: string;
    acceptedAt: Date | null;
    dismissedAt: Date | null;
  };
  agentId: string | null;
  pr: { id: string; repoId: string; number: number; title: string; body: string | null };
  files: Array<{ path: string; patch: string | null }>;
}

export interface CaseWriteResult {
  case: AgentEvalCase;
  dataset_version: number;
}

export interface QueuedRunResult {
  run: AgentEvalRun;
  /** false when an active run already existed (unique active-run index hit). */
  created: boolean;
}

function pgCode(err: unknown): string | undefined {
  const e = err as { code?: unknown; cause?: { code?: unknown } } | null;
  const code = e?.code ?? e?.cause?.code;
  return typeof code === 'string' ? code : undefined;
}

// Run columns WITHOUT engine/cases snapshots (list endpoints never carry them).
const runColumns = {
  id: t.evalRuns.id,
  agentId: t.evalRuns.agentId,
  status: t.evalRuns.status,
  failureReason: t.evalRuns.failureReason,
  startedAt: t.evalRuns.startedAt,
  finishedAt: t.evalRuns.finishedAt,
  datasetVersion: t.evalRuns.datasetVersion,
  configVersion: t.evalRuns.configVersion,
  configSnapshot: t.evalRuns.configSnapshot,
  progressDone: t.evalRuns.progressDone,
  progressTotal: t.evalRuns.progressTotal,
  recall: t.evalRuns.recall,
  precision: t.evalRuns.precision,
  groundingPassRate: t.evalRuns.groundingPassRate,
  invalidCitations: t.evalRuns.invalidCitations,
  unlabeled: t.evalRuns.unlabeled,
  casesPassed: t.evalRuns.casesPassed,
  casesScored: t.evalRuns.casesScored,
  casesErrored: t.evalRuns.casesErrored,
  durationMs: t.evalRuns.durationMs,
  costUsd: t.evalRuns.costUsd,
};
interface RunRow {
  id: string;
  agentId: string;
  status: string;
  failureReason: string | null;
  startedAt: Date;
  finishedAt: Date | null;
  datasetVersion: number;
  configVersion: number;
  configSnapshot: unknown;
  progressDone: number;
  progressTotal: number;
  recall: number | null;
  precision: number | null;
  groundingPassRate: number | null;
  invalidCitations: number;
  unlabeled: number;
  casesPassed: number;
  casesScored: number;
  casesErrored: number;
  durationMs: number | null;
  costUsd: number | null;
}

function toRun(r: RunRow): AgentEvalRun {
  const done = (COMPLETED_STATUSES as readonly string[]).includes(r.status);
  const metrics: AgentEvalMetrics | null = done
    ? {
        recall: r.recall,
        precision: r.precision,
        grounding_pass_rate: r.groundingPassRate,
        invalid_citations: r.invalidCitations,
        unlabeled: r.unlabeled,
        cases_passed: r.casesPassed,
        cases_scored: r.casesScored,
        cases_errored: r.casesErrored,
      }
    : null;
  return {
    id: r.id,
    agent_id: r.agentId,
    status: r.status as AgentEvalRunStatus,
    failure_reason: r.failureReason,
    started_at: r.startedAt.toISOString(),
    finished_at: r.finishedAt ? r.finishedAt.toISOString() : null,
    dataset_version: r.datasetVersion,
    config_version: r.configVersion,
    config_snapshot: r.configSnapshot as AgentEvalConfigSnapshot,
    progress: { done: r.progressDone, total: r.progressTotal },
    metrics,
    cost_usd: r.costUsd,
    duration_ms: r.durationMs,
  };
}

function toResult(r: typeof t.evalRunResults.$inferSelect): AgentEvalCaseResult {
  return {
    case_id: r.caseId,
    case_name: r.caseName,
    outcome: r.outcome,
    error: r.error,
    matched: (r.matched ?? []) as EvalExpectation[],
    missed: (r.missed ?? []) as EvalExpectation[],
    violated: (r.violated ?? []) as EvalExpectation[],
    findings: (r.findings ?? []) as AgentEvalCaseResult['findings'],
    dropped: (r.dropped ?? []) as AgentEvalCaseResult['dropped'],
    tokens_in: r.tokensIn,
    tokens_out: r.tokensOut,
    cost_usd: r.costUsd,
    duration_ms: r.durationMs,
  };
}

type CaseRow = typeof t.evalCases.$inferSelect;

function toCase(
  r: CaseRow,
  lastOutcome: EvalCaseOutcome,
  link: { repoId: string | null; prNumber: number | null } | null,
): AgentEvalCase {
  return {
    id: r.id,
    agent_id: r.agentId ?? r.ownerId,
    name: r.name,
    input_diff: r.inputDiff ?? '',
    input_meta: (r.inputMeta ?? null) as AgentEvalCaseMeta | null,
    expectations: (r.expectations ?? []) as EvalExpectation[],
    notes: r.notes,
    source_finding_id: r.sourceFindingId,
    source_link:
      link && link.repoId !== null && link.prNumber !== null
        ? { repo_id: link.repoId, pr_number: link.prNumber }
        : null,
    created_at: r.createdAt.toISOString(),
    updated_at: r.updatedAt.toISOString(),
    last_outcome: lastOutcome,
  };
}

export class EvalsRepository implements EvalRunStore {
  constructor(private db: Db) {}

  // ------------------------------------------------------------------ cases

  /** Latest-completed-run outcome per case id for an agent. */
  private async lastOutcomes(
    workspaceId: string,
    agentId: string,
  ): Promise<Map<string, EvalCaseOutcome>> {
    const [latest] = await this.db
      .select({ id: t.evalRuns.id })
      .from(t.evalRuns)
      .where(
        and(
          eq(t.evalRuns.workspaceId, workspaceId),
          eq(t.evalRuns.agentId, agentId),
          inArray(t.evalRuns.status, [...COMPLETED_STATUSES]),
        ),
      )
      .orderBy(desc(t.evalRuns.startedAt))
      .limit(1);
    const out = new Map<string, EvalCaseOutcome>();
    if (!latest) return out;
    const rows = await this.db
      .select({ caseId: t.evalRunResults.caseId, outcome: t.evalRunResults.outcome })
      .from(t.evalRunResults)
      .where(eq(t.evalRunResults.runId, latest.id));
    for (const r of rows) out.set(r.caseId, r.outcome);
    return out;
  }

  private caseSelect() {
    return this.db
      .select({
        c: t.evalCases,
        repoId: t.pullRequests.repoId,
        prNumber: t.pullRequests.number,
      })
      .from(t.evalCases)
      .leftJoin(t.findings, eq(t.findings.id, t.evalCases.sourceFindingId))
      .leftJoin(t.reviews, eq(t.reviews.id, t.findings.reviewId))
      .leftJoin(
        t.pullRequests,
        and(
          eq(t.pullRequests.id, t.reviews.prId),
          eq(t.pullRequests.workspaceId, t.evalCases.workspaceId),
        ),
      );
  }

  async getDatasetVersion(workspaceId: string, agentId: string): Promise<number | null> {
    const [row] = await this.db
      .select({ v: t.agents.evalDatasetVersion })
      .from(t.agents)
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.id, agentId)));
    return row ? row.v : null;
  }

  async listCases(workspaceId: string, agentId: string): Promise<AgentEvalCaseList | null> {
    const version = await this.getDatasetVersion(workspaceId, agentId);
    if (version === null) return null;
    const rows = await this.caseSelect()
      .where(and(eq(t.evalCases.workspaceId, workspaceId), eq(t.evalCases.agentId, agentId)))
      .orderBy(asc(t.evalCases.createdAt), asc(t.evalCases.id));
    const outcomes = await this.lastOutcomes(workspaceId, agentId);
    return {
      dataset_version: version,
      cases: rows.map((r) => toCase(r.c, outcomes.get(r.c.id) ?? 'never_run', r)),
    };
  }

  async getCase(
    workspaceId: string,
    agentId: string,
    caseId: string,
  ): Promise<AgentEvalCase | null> {
    const [row] = await this.caseSelect().where(
      and(
        eq(t.evalCases.workspaceId, workspaceId),
        eq(t.evalCases.agentId, agentId),
        eq(t.evalCases.id, caseId),
      ),
    );
    if (!row) return null;
    const outcomes = await this.lastOutcomes(workspaceId, agentId);
    return toCase(row.c, outcomes.get(row.c.id) ?? 'never_run', row);
  }

  /** The existing case promoted from this finding for this agent (or null). */
  async findCaseBySourceFinding(
    workspaceId: string,
    agentId: string,
    findingId: string,
  ): Promise<AgentEvalCase | null> {
    const [row] = await this.db
      .select({ id: t.evalCases.id })
      .from(t.evalCases)
      .where(
        and(
          eq(t.evalCases.workspaceId, workspaceId),
          eq(t.evalCases.agentId, agentId),
          eq(t.evalCases.sourceFindingId, findingId),
        ),
      );
    return row ? this.getCase(workspaceId, agentId, row.id) : null;
  }

  /** Atomic `eval_dataset_version + 1` (targeted; never via AgentsRepository.update). */
  private async bumpDatasetVersion(
    tx: Pick<Db, 'update'>,
    workspaceId: string,
    agentId: string,
  ): Promise<number> {
    const [row] = await tx
      .update(t.agents)
      .set({ evalDatasetVersion: sql`${t.agents.evalDatasetVersion} + 1` })
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.id, agentId)))
      .returning({ v: t.agents.evalDatasetVersion });
    if (!row) throw new NotFoundError('Agent not found');
    return row.v;
  }

  async insertCase(
    workspaceId: string,
    agentId: string,
    input: AgentEvalCaseInput,
  ): Promise<CaseWriteResult> {
    let created: { id: string; version: number };
    try {
      created = await this.db.transaction(async (tx) => {
        const version = await this.bumpDatasetVersion(tx, workspaceId, agentId);
        const [row] = await tx
          .insert(t.evalCases)
          .values({
            workspaceId,
            ownerKind: 'agent',
            ownerId: agentId,
            agentId,
            name: input.name,
            inputDiff: input.input_diff,
            inputMeta: input.input_meta ?? null,
            expectations: input.expectations,
            notes: input.notes ?? null,
            sourceFindingId: input.source_finding_id ?? null,
          })
          .returning({ id: t.evalCases.id });
        return { id: row!.id, version };
      });
    } catch (err) {
      if (pgCode(err) === '23505') {
        throw new ConflictError('A case for this finding already exists for this agent');
      }
      throw err;
    }
    const c = await this.getCase(workspaceId, agentId, created.id);
    return { case: c!, dataset_version: created.version };
  }

  async updateCase(
    workspaceId: string,
    agentId: string,
    caseId: string,
    input: AgentEvalCaseInput,
  ): Promise<CaseWriteResult> {
    const version = await this.db.transaction(async (tx) => {
      const v = await this.bumpDatasetVersion(tx, workspaceId, agentId);
      const rows = await tx
        .update(t.evalCases)
        .set({
          name: input.name,
          inputDiff: input.input_diff,
          inputMeta: input.input_meta ?? null,
          expectations: input.expectations,
          notes: input.notes ?? null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(t.evalCases.workspaceId, workspaceId),
            eq(t.evalCases.agentId, agentId),
            eq(t.evalCases.id, caseId),
          ),
        )
        .returning({ id: t.evalCases.id });
      if (rows.length === 0) throw new NotFoundError('Eval case not found'); // rolls back the bump
      return v;
    });
    const c = await this.getCase(workspaceId, agentId, caseId);
    return { case: c!, dataset_version: version };
  }

  async deleteCase(
    workspaceId: string,
    agentId: string,
    caseId: string,
  ): Promise<{ dataset_version: number }> {
    const version = await this.db.transaction(async (tx) => {
      const v = await this.bumpDatasetVersion(tx, workspaceId, agentId);
      const rows = await tx
        .delete(t.evalCases)
        .where(
          and(
            eq(t.evalCases.workspaceId, workspaceId),
            eq(t.evalCases.agentId, agentId),
            eq(t.evalCases.id, caseId),
          ),
        )
        .returning({ id: t.evalCases.id });
      if (rows.length === 0) throw new NotFoundError('Eval case not found');
      return v;
    });
    return { dataset_version: version };
  }

  /** Finding + its review's agent + PR + PR files (for case drafts). Null if not in workspace. */
  async getFindingContext(
    workspaceId: string,
    findingId: string,
  ): Promise<EvalFindingContext | null> {
    const [row] = await this.db
      .select({
        f: t.findings,
        agentId: t.reviews.agentId,
        prId: t.pullRequests.id,
        repoId: t.pullRequests.repoId,
        prNumber: t.pullRequests.number,
        prTitle: t.pullRequests.title,
        prBody: t.pullRequests.body,
      })
      .from(t.findings)
      .innerJoin(t.reviews, eq(t.reviews.id, t.findings.reviewId))
      .innerJoin(t.pullRequests, eq(t.pullRequests.id, t.reviews.prId))
      .where(and(eq(t.findings.id, findingId), eq(t.reviews.workspaceId, workspaceId)));
    if (!row) return null;
    const files = await this.db
      .select({ path: t.prFiles.path, patch: t.prFiles.patch })
      .from(t.prFiles)
      .where(eq(t.prFiles.prId, row.prId))
      .orderBy(asc(t.prFiles.path));
    return {
      finding: {
        id: row.f.id,
        file: row.f.file,
        startLine: row.f.startLine,
        endLine: row.f.endLine,
        severity: row.f.severity,
        category: row.f.category,
        title: row.f.title,
        acceptedAt: row.f.acceptedAt,
        dismissedAt: row.f.dismissedAt,
      },
      agentId: row.agentId,
      pr: {
        id: row.prId,
        repoId: row.repoId,
        number: row.prNumber,
        title: row.prTitle,
        body: row.prBody,
      },
      files,
    };
  }

  // ------------------------------------------------------------------- runs

  /**
   * Creates a queued run with a FROZEN snapshot (agent config + enabled skill
   * bodies + cases) in one transaction. If the active-run unique index fires
   * (23505) returns the existing active run with `created: false`.
   * Returns null when the agent is not in the workspace.
   */
  async insertQueuedRun(workspaceId: string, agentId: string): Promise<QueuedRunResult | null> {
    try {
      const id = await this.db.transaction(async (tx) => {
        const [agent] = await tx
          .select()
          .from(t.agents)
          .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.id, agentId)));
        if (!agent) return null;
        const skillRows = await tx
          .select({ s: t.skills })
          .from(t.agentSkills)
          .innerJoin(t.skills, eq(t.skills.id, t.agentSkills.skillId))
          .where(
            and(
              eq(t.agentSkills.agentId, agentId),
              eq(t.agentSkills.enabled, true),
              eq(t.skills.enabled, true),
            ),
          )
          .orderBy(asc(t.agentSkills.order), asc(t.skills.name));
        const caseRows = await tx
          .select()
          .from(t.evalCases)
          .where(and(eq(t.evalCases.workspaceId, workspaceId), eq(t.evalCases.agentId, agentId)))
          .orderBy(asc(t.evalCases.createdAt), asc(t.evalCases.id));

        const config: AgentEvalConfigSnapshot = {
          provider: agent.provider,
          model: agent.model,
          system_prompt: agent.systemPrompt,
          strategy: agent.strategy,
          skills: skillRows.map(({ s }) => ({ id: s.id, name: s.name, version: s.version })),
        };
        const engine: EngineSnapshot = {
          system_prompt: agent.systemPrompt,
          strategy: agent.strategy,
          skills: skillRows.map(({ s }) => ({
            id: s.id,
            name: s.name,
            version: s.version,
            description: s.description,
            body: s.body,
          })),
        };
        const cases: EvalSnapshotCase[] = caseRows.map((c) => ({
          id: c.id,
          name: c.name,
          input_diff: c.inputDiff ?? '',
          input_meta: (c.inputMeta ?? null) as AgentEvalCaseMeta | null,
          expectations: (c.expectations ?? []) as EvalExpectation[],
        }));
        const [run] = await tx
          .insert(t.evalRuns)
          .values({
            workspaceId,
            agentId,
            status: 'queued',
            datasetVersion: agent.evalDatasetVersion,
            configVersion: agent.version,
            configSnapshot: config,
            engineSnapshot: engine,
            casesSnapshot: cases,
            progressTotal: cases.length,
          })
          .returning({ id: t.evalRuns.id });
        return run!.id;
      });
      if (id === null) return null;
      const run = await this.getRun(workspaceId, id);
      return { run: run!, created: true };
    } catch (err) {
      if (pgCode(err) !== '23505') throw err;
      const [active] = await this.db
        .select(runColumns)
        .from(t.evalRuns)
        .where(
          and(
            eq(t.evalRuns.workspaceId, workspaceId),
            eq(t.evalRuns.agentId, agentId),
            inArray(t.evalRuns.status, [...ACTIVE_STATUSES]),
          ),
        )
        .limit(1);
      if (!active) throw err;
      return { run: toRun(active), created: false };
    }
  }

  async getRun(workspaceId: string, runId: string): Promise<AgentEvalRun | null> {
    const [row] = await this.db
      .select(runColumns)
      .from(t.evalRuns)
      .where(and(eq(t.evalRuns.workspaceId, workspaceId), eq(t.evalRuns.id, runId)));
    return row ? toRun(row) : null;
  }

  async getRunDetail(workspaceId: string, runId: string): Promise<AgentEvalRunDetail | null> {
    const run = await this.getRun(workspaceId, runId);
    if (!run) return null;
    const rows = await this.db
      .select()
      .from(t.evalRunResults)
      .where(eq(t.evalRunResults.runId, runId))
      .orderBy(asc(t.evalRunResults.position));
    return { run, results: rows.map(toResult) };
  }

  /** Newest first, without snapshot columns. */
  async listRuns(workspaceId: string, agentId: string, limit: number): Promise<AgentEvalRun[]> {
    const rows = await this.db
      .select(runColumns)
      .from(t.evalRuns)
      .where(and(eq(t.evalRuns.workspaceId, workspaceId), eq(t.evalRuns.agentId, agentId)))
      .orderBy(desc(t.evalRuns.startedAt))
      .limit(limit);
    return rows.map(toRun);
  }

  /** Eval dashboard: agents with >= 1 case; 2 queries for runs (no N+1). */
  async dashboard(workspaceId: string): Promise<AgentEvalDashboard> {
    const agentRows = await this.db
      .select({ id: t.agents.id, name: t.agents.name, model: t.agents.model })
      .from(t.agents)
      .where(
        and(
          eq(t.agents.workspaceId, workspaceId),
          sql`exists (select 1 from ${t.evalCases} where ${t.evalCases.agentId} = ${t.agents.id})`,
        ),
      )
      .orderBy(asc(t.agents.name));
    const ids = agentRows.map((a) => a.id);

    const runsByAgent = new Map<string, AgentEvalRun[]>();
    if (ids.length > 0) {
      const ranked = this.db
        .select({
          id: t.evalRuns.id,
          rn: sql<number>`row_number() over (partition by ${t.evalRuns.agentId} order by ${t.evalRuns.startedAt} desc)`.as(
            'rn',
          ),
        })
        .from(t.evalRuns)
        .where(and(eq(t.evalRuns.workspaceId, workspaceId), inArray(t.evalRuns.agentId, ids)))
        .as('ranked');
      const rows = await this.db
        .select(runColumns)
        .from(t.evalRuns)
        .innerJoin(ranked, eq(ranked.id, t.evalRuns.id))
        .where(sql`${ranked.rn} <= ${DASHBOARD_TREND_RUNS}`)
        .orderBy(desc(t.evalRuns.startedAt));
      for (const r of rows) {
        const run = toRun(r);
        const list = runsByAgent.get(run.agent_id) ?? [];
        list.push(run);
        runsByAgent.set(run.agent_id, list);
      }
    }

    const agents = agentRows.map((a) => {
      const runs = runsByAgent.get(a.id) ?? [];
      const completed = runs
        .filter((r) => r.metrics != null)
        .slice()
        .reverse(); // oldest -> newest for the chart
      return {
        agent_id: a.id,
        name: a.name,
        model: a.model,
        latest_run: runs[0] ?? null,
        trend: completed.map((r) => ({
          run_id: r.id,
          started_at: r.started_at,
          recall: r.metrics?.recall ?? null,
          precision: r.metrics?.precision ?? null,
          grounding_pass_rate: r.metrics?.grounding_pass_rate ?? null,
        })),
      };
    });

    const recent = await this.db
      .select({ run: runColumns, agentName: t.agents.name })
      .from(t.evalRuns)
      .leftJoin(t.agents, eq(t.agents.id, t.evalRuns.agentId))
      .where(eq(t.evalRuns.workspaceId, workspaceId))
      .orderBy(desc(t.evalRuns.startedAt))
      .limit(DASHBOARD_RECENT_RUNS);
    return {
      agents,
      recent_runs: recent.map((r) => ({ ...toRun(r.run), agent_name: r.agentName })),
    };
  }

  /** Startup reaper: queued|running runs from a dead process become failed. */
  async reapInterrupted(): Promise<number> {
    const rows = await this.db
      .update(t.evalRuns)
      .set({ status: 'failed', failureReason: INTERRUPTED_REASON, finishedAt: new Date() })
      .where(inArray(t.evalRuns.status, [...ACTIVE_STATUSES]))
      .returning({ id: t.evalRuns.id });
    return rows.length;
  }

  // ------------------------------------------------------ EvalRunStore impl

  async loadSnapshot(runId: string): Promise<EvalRunSnapshot | null> {
    const [row] = await this.db
      .select({
        config: t.evalRuns.configSnapshot,
        engine: t.evalRuns.engineSnapshot,
        cases: t.evalRuns.casesSnapshot,
      })
      .from(t.evalRuns)
      .where(eq(t.evalRuns.id, runId));
    if (!row) return null;
    const config = row.config as AgentEvalConfigSnapshot;
    const engine = row.engine as EngineSnapshot;
    return {
      runId,
      provider: config.provider,
      model: config.model,
      systemPrompt: engine.system_prompt,
      strategy: engine.strategy,
      skills: engine.skills,
      cases: row.cases as EvalSnapshotCase[],
    };
  }

  async setStatus(runId: string, status: 'running'): Promise<void> {
    await this.db.update(t.evalRuns).set({ status }).where(eq(t.evalRuns.id, runId));
  }

  async recordCaseResult(runId: string, r: AgentEvalCaseResult): Promise<void> {
    await this.db.insert(t.evalRunResults).values({
      runId,
      position: sql`(select count(*) from ${t.evalRunResults} where ${t.evalRunResults.runId} = ${runId})`,
      caseId: r.case_id,
      caseName: r.case_name,
      outcome: r.outcome === 'never_run' ? 'errored' : r.outcome,
      error: r.error ?? null,
      matched: r.matched,
      missed: r.missed,
      violated: r.violated,
      findings: r.findings,
      dropped: r.dropped,
      tokensIn: r.tokens_in ?? null,
      tokensOut: r.tokens_out ?? null,
      costUsd: r.cost_usd ?? null,
      durationMs: r.duration_ms ?? null,
    });
  }

  async bumpProgress(runId: string, done: number, total: number): Promise<void> {
    await this.db
      .update(t.evalRuns)
      .set({ progressDone: done, progressTotal: total })
      .where(eq(t.evalRuns.id, runId));
  }

  async finalize(runId: string, final: EvalRunFinal): Promise<void> {
    const m = final.metrics;
    await this.db
      .update(t.evalRuns)
      .set({
        status: final.status,
        failureReason: final.failure_reason ?? null,
        finishedAt: new Date(),
        durationMs: final.duration_ms,
        costUsd: final.cost_usd ?? null,
        ...(m
          ? {
              recall: m.recall ?? null,
              precision: m.precision ?? null,
              groundingPassRate: m.grounding_pass_rate ?? null,
              invalidCitations: m.invalid_citations,
              unlabeled: m.unlabeled,
              casesPassed: m.cases_passed,
              casesScored: m.cases_scored,
              casesErrored: m.cases_errored,
            }
          : {}),
      })
      .where(eq(t.evalRuns.id, runId));
  }
}
