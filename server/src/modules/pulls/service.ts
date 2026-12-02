import type { PrRef } from '@devdigest/shared';
import { AppError } from '../../platform/errors.js';
import type { PullLookupDeps } from './ports.js';

/**
 * PR lookup use case: GitHub `owner/name` + PR number → internal repo/PR ids.
 * Read-only — it never syncs from GitHub; a PR that is not imported yet is a
 * `pr_not_imported` 404 whose details carry the `repo_id` to poll.
 */
export class PullLookupService {
  constructor(private deps: PullLookupDeps) {}

  async resolve(workspaceId: string, input: { repo: string; number: number }): Promise<PrRef> {
    const { store } = this.deps;
    const repoId = await store.findRepoId(workspaceId, input.repo);
    if (!repoId) {
      throw new AppError('repo_not_found', 'Repository is not added to DevDigest', 404, {
        repo: input.repo,
      });
    }
    const pr = await store.findPull(workspaceId, repoId, input.number);
    if (!pr) {
      throw new AppError('pr_not_imported', 'Pull request is not imported yet', 404, {
        repo_id: repoId,
        number: input.number,
      });
    }
    return pr;
  }
}
