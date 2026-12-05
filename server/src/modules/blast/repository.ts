import { and, asc, eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { BlastPullInput } from './domain.js';
import type { BlastStore } from './ports.js';

/** Drizzle implementation of `BlastStore` (read-only). */
export class BlastRepository implements BlastStore {
  constructor(private db: Db) {}

  async getPull(workspaceId: string, prId: string): Promise<BlastPullInput | null> {
    const [row] = await this.db
      .select({
        repoId: t.pullRequests.repoId,
        number: t.pullRequests.number,
        base: t.pullRequests.base,
        owner: t.repos.owner,
        name: t.repos.name,
      })
      .from(t.pullRequests)
      .innerJoin(t.repos, eq(t.repos.id, t.pullRequests.repoId))
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
    if (!row) return null;

    const files = await this.db
      .select({ path: t.prFiles.path })
      .from(t.prFiles)
      .where(eq(t.prFiles.prId, prId))
      .orderBy(asc(t.prFiles.path));

    return { ...row, paths: files.map((f) => f.path) };
  }
}
