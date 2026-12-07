import { and, asc, eq } from 'drizzle-orm';
import { PrBrief } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { BriefPullContext, BriefStore } from './ports.js';

/** Drizzle implementation of the PR Brief store (M5): `pr_brief` (pr_id PK, json jsonb). */
export class BriefRepository implements BriefStore {
  constructor(private db: Db) {}

  async getPullContext(workspaceId: string, prId: string): Promise<BriefPullContext | undefined> {
    const [row] = await this.db
      .select({
        id: t.pullRequests.id,
        number: t.pullRequests.number,
        title: t.pullRequests.title,
        body: t.pullRequests.body,
        headSha: t.pullRequests.headSha,
        base: t.pullRequests.base,
        repoId: t.repos.id,
        owner: t.repos.owner,
        name: t.repos.name,
        fullName: t.repos.fullName,
        clonePath: t.repos.clonePath,
      })
      .from(t.pullRequests)
      .innerJoin(t.repos, eq(t.repos.id, t.pullRequests.repoId))
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
    if (!row) return undefined;
    const files = await this.db
      .select({ path: t.prFiles.path, additions: t.prFiles.additions, deletions: t.prFiles.deletions })
      .from(t.prFiles)
      .where(eq(t.prFiles.prId, prId))
      .orderBy(asc(t.prFiles.path));
    return {
      pull: {
        id: row.id,
        number: row.number,
        title: row.title,
        body: row.body,
        headSha: row.headSha,
        base: row.base,
      },
      repo: {
        id: row.repoId,
        owner: row.owner,
        name: row.name,
        fullName: row.fullName,
        clonePath: row.clonePath,
      },
      files,
    };
  }

  async get(prId: string): Promise<PrBrief | undefined> {
    const [row] = await this.db.select({ json: t.prBrief.json }).from(t.prBrief).where(eq(t.prBrief.prId, prId));
    if (!row) return undefined;
    // jsonb is parsed at the edge; a row in the old (pre-M5) shape reads as "no brief".
    const parsed = PrBrief.safeParse(row.json);
    return parsed.success ? parsed.data : undefined;
  }

  async save(prId: string, brief: PrBrief): Promise<void> {
    await this.db
      .insert(t.prBrief)
      .values({ prId, json: brief })
      .onConflictDoUpdate({ target: t.prBrief.prId, set: { json: brief } });
  }
}
