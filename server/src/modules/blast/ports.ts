import type { GitHubClient, RepoRef } from '@devdigest/shared';
import type { BlastIndexInput, BlastPullInput, PathCommitInput } from './domain.js';

/**
 * Ports for the blast use cases (M4). The repository implements `BlastStore`;
 * everything else is wired in platform/container.ts as narrow functions, so the
 * service never sees the db, the repo-intel facade, git or an SDK directly.
 */

export interface BlastStore {
  /**
   * The PR with its repo and changed paths, or `null` when the PR does not exist
   * in the workspace.
   */
  getPull(workspaceId: string, prId: string): Promise<BlastPullInput | null>;
}

/** Info log surface (built from the request logger in routes.ts). */
export interface BlastLog {
  info(fields: Record<string, unknown>, msg: string): void;
}

export interface BlastDeps {
  store: BlastStore;
  /** One read of the repo-intel index (`RepoIntel.getBlastRadius`). Never throws. */
  blast: (repoId: string, paths: string[]) => Promise<BlastIndexInput>;
  /** `GitClient.logPaths`: base-branch commits touching `paths`, newest first. */
  logPaths: (repo: RepoRef, ref: string, paths: string[], limit: number) => Promise<PathCommitInput[]>;
  /** GitHub client for PR metadata; throws `ConfigError` with no token. */
  github: () => Promise<Pick<GitHubClient, 'getPullRequest'>>;
}
