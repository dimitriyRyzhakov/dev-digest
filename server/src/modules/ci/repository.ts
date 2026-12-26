import { and, desc, eq, inArray, isNotNull, lte, or, isNull, sql } from 'drizzle-orm';
import type { CiInstallation, CiRun, CiRunStatus } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { RUNS_LIMIT } from './constants.js';
import type {
  CiInstallState,
  CiInstallTarget,
  CiRepo,
  CiRunFilter,
  CiStore,
  ImportedRun,
  SaveInstallation,
} from './ports.js';

/**
 * CI data access (M6). Installations carry no workspace of their own, so every
 * read reaches the workspace through their agent. Imported runs are
 * `agent_runs` rows with `source='ci'` and no `pr_id`, which keeps them out of
 * the PR history and PR cost.
 */
export class CiRepository implements CiStore {
  constructor(private db: Db) {}

  async findRepo(workspaceId: string, fullName: string): Promise<CiRepo | undefined> {
    const [row] = await this.db
      .select({ owner: t.repos.owner, name: t.repos.name, fullName: t.repos.fullName })
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.fullName, fullName)));
    return row;
  }

  async installationFor(workspaceId: string, repo: string) {
    const [row] = await this.db
      .select({ agentId: t.ciInstallations.agentId, manifestFile: t.ciInstallations.manifestFile })
      .from(t.ciInstallations)
      .innerJoin(t.agents, eq(t.agents.id, t.ciInstallations.agentId))
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.ciInstallations.repo, repo)));
    return row;
  }

  async saveInstallation(workspaceId: string, input: SaveInstallation): Promise<void> {
    await this.db.transaction(async (tx) => {
      // The repository row is the lock: two exports to it, by one agent or by
      // two, are saved one after the other and end up as one installation.
      await tx
        .select({ id: t.repos.id })
        .from(t.repos)
        .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.fullName, input.repo)))
        .for('update');
      const [existing] = await tx
        .select({ id: t.ciInstallations.id, agentId: t.ciInstallations.agentId })
        .from(t.ciInstallations)
        .innerJoin(t.agents, eq(t.agents.id, t.ciInstallations.agentId))
        .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.ciInstallations.repo, input.repo)));

      if (!existing) {
        await tx.insert(t.ciInstallations).values({ ...input, targetType: 'gha' });
        return;
      }
      await tx
        .update(t.ciInstallations)
        .set({ ...input, ...(existing.agentId === input.agentId ? {} : { installedAt: new Date() }) })
        .where(eq(t.ciInstallations.id, existing.id));
    });
  }

  async listForAgent(workspaceId: string, agentId: string): Promise<CiInstallation[]> {
    const rows = await this.db
      .select({ installation: t.ciInstallations })
      .from(t.ciInstallations)
      .innerJoin(t.agents, eq(t.agents.id, t.ciInstallations.agentId))
      .where(
        and(
          eq(t.agents.workspaceId, workspaceId),
          eq(t.ciInstallations.agentId, agentId),
          inArray(t.ciInstallations.state, ['pr_open', 'active']),
        ),
      )
      .orderBy(t.ciInstallations.repo);

    const latest = await this.db
      .selectDistinctOn([t.agentRuns.ciRepo], {
        repo: t.agentRuns.ciRepo,
        status: t.agentRuns.status,
        ranAt: t.agentRuns.ranAt,
      })
      .from(t.agentRuns)
      .where(
        and(
          eq(t.agentRuns.workspaceId, workspaceId),
          eq(t.agentRuns.source, 'ci'),
          eq(t.agentRuns.agentId, agentId),
        ),
      )
      .orderBy(t.agentRuns.ciRepo, desc(t.agentRuns.ranAt));
    const lastRun = new Map(
      latest.map((r) => [r.repo, { status: toStatus(r.status), ran_at: r.ranAt.toISOString() }]),
    );

    return rows.map(({ installation: i }) => ({
      id: i.id,
      agent_id: i.agentId,
      repo: i.repo,
      target_type: i.targetType,
      installed_at: i.installedAt.toISOString(),
      agent_version: i.agentVersion,
      state: i.state === 'active' ? 'active' : 'pr_open',
      pr_url: i.prUrl,
      last_run: lastRun.get(i.repo) ?? null,
    }));
  }

  async listForImport(workspaceId: string): Promise<CiInstallTarget[]> {
    const rows = await this.db
      .select({
        id: t.ciInstallations.id,
        agentId: t.ciInstallations.agentId,
        manifestFile: t.ciInstallations.manifestFile,
        installedAt: t.ciInstallations.installedAt,
        owner: t.repos.owner,
        name: t.repos.name,
        fullName: t.repos.fullName,
      })
      .from(t.ciInstallations)
      .innerJoin(t.agents, eq(t.agents.id, t.ciInstallations.agentId))
      .innerJoin(
        t.repos,
        and(
          eq(t.repos.fullName, t.ciInstallations.repo),
          eq(t.repos.workspaceId, t.agents.workspaceId),
        ),
      )
      .where(and(eq(t.agents.workspaceId, workspaceId), isNotNull(t.ciInstallations.manifestFile)));
    return rows.map(({ owner, name, fullName, manifestFile, ...row }) => ({
      ...row,
      manifestFile: manifestFile!,
      repo: { owner, name, fullName },
    }));
  }

  async setState(id: string, state: CiInstallState, prUrl: string | null): Promise<void> {
    await this.db.update(t.ciInstallations).set({ state, prUrl }).where(eq(t.ciInstallations.id, id));
  }

  async knownRuns(workspaceId: string, repo: string): Promise<Map<string, number>> {
    const rows = await this.db
      .select({ runId: t.agentRuns.githubRunId, attempt: t.agentRuns.githubRunAttempt })
      .from(t.agentRuns)
      .where(
        and(
          eq(t.agentRuns.workspaceId, workspaceId),
          eq(t.agentRuns.ciRepo, repo),
          isNotNull(t.agentRuns.githubRunId),
        ),
      );
    return new Map(rows.map((r) => [r.runId!, r.attempt ?? 0]));
  }

  async upsertRun(workspaceId: string, run: ImportedRun): Promise<void> {
    const fields = {
      ciRepo: run.repo,
      ciPrNumber: run.prNumber,
      ciVerdict: run.verdict,
      ciUrl: run.url,
      githubRunAttempt: run.attempt,
      status: run.status,
      findingsCount: run.findingsCount,
      costUsd: run.costUsd,
      durationMs: run.durationMs,
      ranAt: run.ranAt,
    };
    await this.db
      .insert(t.agentRuns)
      .values({ ...fields, workspaceId, agentId: run.agentId, source: 'ci', githubRunId: run.runId })
      .onConflictDoUpdate({
        target: [t.agentRuns.workspaceId, t.agentRuns.githubRunId],
        set: fields,
        // A slower parallel import must not put an older attempt back.
        setWhere: or(
          isNull(t.agentRuns.githubRunAttempt),
          lte(t.agentRuns.githubRunAttempt, sql`excluded.github_run_attempt`),
        ),
      });
  }

  async listRuns(workspaceId: string, filter: CiRunFilter): Promise<CiRun[]> {
    const rows = await this.db
      .select({ run: t.agentRuns, agentName: t.agents.name })
      .from(t.agentRuns)
      .leftJoin(t.agents, eq(t.agents.id, t.agentRuns.agentId))
      .where(
        and(
          eq(t.agentRuns.workspaceId, workspaceId),
          eq(t.agentRuns.source, 'ci'),
          filter.repo !== undefined ? eq(t.agentRuns.ciRepo, filter.repo) : undefined,
          filter.agentId !== undefined ? eq(t.agentRuns.agentId, filter.agentId) : undefined,
        ),
      )
      .orderBy(desc(t.agentRuns.ranAt))
      .limit(RUNS_LIMIT);
    return rows.map(({ run, agentName }) => ({
      id: run.id,
      agent_id: run.agentId,
      agent_name: agentName,
      repo: run.ciRepo,
      pr_number: run.ciPrNumber,
      status: toStatus(run.status),
      verdict: run.ciVerdict,
      findings_count: run.findingsCount,
      cost_usd: run.costUsd,
      duration_ms: run.durationMs,
      ran_at: run.ranAt.toISOString(),
      github_url: run.ciUrl,
    }));
  }
}

function toStatus(status: string | null): CiRunStatus {
  return status === 'succeeded' ? 'succeeded' : 'failed';
}
