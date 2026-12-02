import { and, eq, sql } from 'drizzle-orm';
import { PrStatus, type PrRef } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { PullRow } from '../../db/rows.js';
import type { PullLookupStore } from './ports.js';

/** Maps a `pull_requests` row to the `PrRef` contract (status = GitHub state). */
export function rowToPrRef(row: PullRow): PrRef {
  return {
    repo_id: row.repoId,
    pr_id: row.id,
    number: row.number,
    title: row.title,
    head_sha: row.headSha,
    // `status` is a text column; unknown legacy values degrade to 'open' instead of breaking the contract.
    status: PrStatus.catch('open').parse(row.status),
  };
}

/** Drizzle implementation of `PullLookupStore` (read-only, workspace-scoped). */
export class PullLookupRepository implements PullLookupStore {
  constructor(private db: Db) {}

  async findRepoId(workspaceId: string, fullName: string): Promise<string | undefined> {
    const [row] = await this.db
      .select({ id: t.repos.id })
      .from(t.repos)
      .where(
        and(
          eq(t.repos.workspaceId, workspaceId),
          // GitHub owner/repo names are case-insensitive.
          eq(sql`lower(${t.repos.fullName})`, fullName.toLowerCase()),
        ),
      )
      .limit(1);
    return row?.id;
  }

  async findPull(workspaceId: string, repoId: string, number: number): Promise<PrRef | undefined> {
    const [row] = await this.db
      .select()
      .from(t.pullRequests)
      .where(
        and(
          eq(t.pullRequests.workspaceId, workspaceId),
          eq(t.pullRequests.repoId, repoId),
          eq(t.pullRequests.number, number),
        ),
      )
      .limit(1);
    return row ? rowToPrRef(row) : undefined;
  }
}
