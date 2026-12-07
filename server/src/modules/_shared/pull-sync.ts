import pLimit from 'p-limit';
import type { PrMeta } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';

/**
 * Upsert the PR list fetched from GitHub into `pull_requests`. Shared by the
 * PR list route and the manual poll so both keep the same columns in sync.
 *
 * On conflict every field GitHub can change after a PR is opened is refreshed:
 * a retargeted base branch, a renamed head branch, new commits (head sha, line
 * counts, file count), title, status. Without `base` the review diff would
 * keep running against the old base. `author` and `opened_at` never change.
 *
 * Upserts run in parallel, at most `concurrency` at a time (GITHUB_SYNC_CONCURRENCY),
 * so a repo with hundreds of PRs no longer waits on one round-trip per row.
 */
export async function upsertPullRequests(
  db: Db,
  workspaceId: string,
  repoId: string,
  pulls: PrMeta[],
  concurrency = 4,
): Promise<number> {
  const limit = pLimit(concurrency);
  const syncedAt = new Date();
  await Promise.all(
    pulls.map((pr) => limit(() => upsertOne(db, workspaceId, repoId, pr, syncedAt))),
  );
  return pulls.length;
}

async function upsertOne(
  db: Db,
  workspaceId: string,
  repoId: string,
  pr: PrMeta,
  syncedAt: Date,
): Promise<void> {
  const updatedAt = pr.updated_at ? new Date(pr.updated_at) : null;
  await db
    .insert(t.pullRequests)
    .values({
      workspaceId,
      repoId,
      number: pr.number,
      title: pr.title,
      author: pr.author,
      branch: pr.branch,
      base: pr.base,
      headSha: pr.head_sha,
      additions: pr.additions,
      deletions: pr.deletions,
      filesCount: pr.files_count,
      status: pr.status,
      openedAt: pr.opened_at ? new Date(pr.opened_at) : null,
      updatedAt,
      syncedAt,
    })
    .onConflictDoUpdate({
      target: [t.pullRequests.repoId, t.pullRequests.number],
      set: {
        title: pr.title,
        branch: pr.branch,
        base: pr.base,
        headSha: pr.head_sha,
        additions: pr.additions,
        deletions: pr.deletions,
        filesCount: pr.files_count,
        status: pr.status,
        updatedAt,
        syncedAt,
      },
    });
}
