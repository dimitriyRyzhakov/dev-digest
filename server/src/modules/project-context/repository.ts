import { and, asc, count, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { ProjectDoc, type ProjectDocUsedBy } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type {
  AttachmentOwner,
  AttachmentStore,
  ContextRepo,
  DocScanStore,
  StoredScan,
} from './ports.js';

const StoredDocs = z.array(ProjectDoc);

/** Timestamps may come back as Date or string depending on the driver path. */
function toIso(value: Date | string): string {
  return new Date(value).toISOString();
}

function rowToScan(row: typeof t.projectDocScans.$inferSelect): StoredScan | undefined {
  // jsonb is parsed at the edge; a row that no longer matches the contract is
  // treated as "never scanned" (the next Refresh rewrites it).
  const docs = StoredDocs.safeParse(row.docs);
  if (!docs.success) return undefined;
  return {
    commitSha: row.commitSha,
    scannedAt: toIso(row.scannedAt),
    totalFound: row.totalFound,
    docs: docs.data,
  };
}

/** Drizzle implementation of the project-context stores (M5). */
export class ProjectContextRepository implements DocScanStore, AttachmentStore {
  constructor(private db: Db) {}

  async getRepo(workspaceId: string, repoId: string): Promise<ContextRepo | undefined> {
    const [row] = await this.db
      .select({
        id: t.repos.id,
        owner: t.repos.owner,
        name: t.repos.name,
        defaultBranch: t.repos.defaultBranch,
        clonePath: t.repos.clonePath,
      })
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.id, repoId)));
    return row;
  }

  async getScan(repoId: string): Promise<StoredScan | undefined> {
    const [row] = await this.db.select().from(t.projectDocScans).where(eq(t.projectDocScans.repoId, repoId));
    return row ? rowToScan(row) : undefined;
  }

  async saveScan(
    workspaceId: string,
    repoId: string,
    scan: { commitSha: string; totalFound: number; docs: ProjectDoc[] },
  ): Promise<StoredScan> {
    const values = {
      repoId,
      workspaceId,
      commitSha: scan.commitSha,
      scannedAt: new Date(),
      totalFound: scan.totalFound,
      docs: scan.docs,
    };
    const [row] = await this.db
      .insert(t.projectDocScans)
      .values(values)
      .onConflictDoUpdate({
        target: t.projectDocScans.repoId,
        set: {
          commitSha: values.commitSha,
          scannedAt: values.scannedAt,
          totalFound: values.totalFound,
          docs: values.docs,
        },
      })
      .returning();
    return { commitSha: row!.commitSha, scannedAt: toIso(row!.scannedAt), totalFound: row!.totalFound, docs: scan.docs };
  }

  async usedBy(repoId: string): Promise<Record<string, ProjectDocUsedBy>> {
    const [agentRows, skillRows] = await Promise.all([
      this.db
        .select({ path: t.agentDocAttachments.path, n: count() })
        .from(t.agentDocAttachments)
        .where(eq(t.agentDocAttachments.repoId, repoId))
        .groupBy(t.agentDocAttachments.path),
      this.db
        .select({ path: t.skillDocAttachments.path, n: count() })
        .from(t.skillDocAttachments)
        .where(eq(t.skillDocAttachments.repoId, repoId))
        .groupBy(t.skillDocAttachments.path),
    ]);
    const out: Record<string, ProjectDocUsedBy> = {};
    for (const r of agentRows) out[r.path] = { agents: Number(r.n), skills: 0 };
    for (const r of skillRows) {
      out[r.path] = { agents: out[r.path]?.agents ?? 0, skills: Number(r.n) };
    }
    return out;
  }

  async getAgent(workspaceId: string, agentId: string): Promise<AttachmentOwner | undefined> {
    const [row] = await this.db
      .select({ id: t.agents.id, name: t.agents.name })
      .from(t.agents)
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.id, agentId)));
    return row;
  }

  async getSkill(workspaceId: string, skillId: string): Promise<AttachmentOwner | undefined> {
    const [row] = await this.db
      .select({ id: t.skills.id, name: t.skills.name })
      .from(t.skills)
      .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.id, skillId)));
    return row;
  }

  async agentPaths(agentId: string, repoId: string): Promise<string[]> {
    const rows = await this.db
      .select({ path: t.agentDocAttachments.path })
      .from(t.agentDocAttachments)
      .where(and(eq(t.agentDocAttachments.agentId, agentId), eq(t.agentDocAttachments.repoId, repoId)))
      .orderBy(asc(t.agentDocAttachments.position));
    return rows.map((r) => r.path);
  }

  async skillPaths(skillIds: string[], repoId: string): Promise<Map<string, string[]>> {
    const out = new Map<string, string[]>();
    if (skillIds.length === 0) return out;
    const rows = await this.db
      .select({ skillId: t.skillDocAttachments.skillId, path: t.skillDocAttachments.path })
      .from(t.skillDocAttachments)
      .where(and(inArray(t.skillDocAttachments.skillId, skillIds), eq(t.skillDocAttachments.repoId, repoId)))
      .orderBy(asc(t.skillDocAttachments.skillId), asc(t.skillDocAttachments.position));
    for (const r of rows) {
      const list = out.get(r.skillId) ?? [];
      list.push(r.path);
      out.set(r.skillId, list);
    }
    return out;
  }

  async agentsWithPaths(repoId: string): Promise<Array<AttachmentOwner & { paths: string[] }>> {
    const rows = await this.db
      .select({ id: t.agents.id, name: t.agents.name, path: t.agentDocAttachments.path })
      .from(t.agentDocAttachments)
      .innerJoin(t.agents, eq(t.agents.id, t.agentDocAttachments.agentId))
      .where(eq(t.agentDocAttachments.repoId, repoId))
      .orderBy(asc(t.agents.name), asc(t.agents.id), asc(t.agentDocAttachments.position));
    const out: Array<AttachmentOwner & { paths: string[] }> = [];
    for (const r of rows) {
      const last = out[out.length - 1];
      if (last && last.id === r.id) last.paths.push(r.path);
      else out.push({ id: r.id, name: r.name, paths: [r.path] });
    }
    return out;
  }

  async saveAgentPaths(agentId: string, repoId: string, paths: string[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .delete(t.agentDocAttachments)
        .where(and(eq(t.agentDocAttachments.agentId, agentId), eq(t.agentDocAttachments.repoId, repoId)));
      if (paths.length > 0) {
        await tx.insert(t.agentDocAttachments).values(paths.map((path, position) => ({ agentId, repoId, path, position })));
      }
    });
  }

  async saveSkillPaths(skillId: string, repoId: string, paths: string[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .delete(t.skillDocAttachments)
        .where(and(eq(t.skillDocAttachments.skillId, skillId), eq(t.skillDocAttachments.repoId, repoId)));
      if (paths.length > 0) {
        await tx.insert(t.skillDocAttachments).values(paths.map((path, position) => ({ skillId, repoId, path, position })));
      }
    });
  }
}
