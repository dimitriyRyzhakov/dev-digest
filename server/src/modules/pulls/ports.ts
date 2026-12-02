import type { PrRef } from '@devdigest/shared';

/**
 * Ports for the PR lookup use case (`GET /pulls/resolve`). The repository
 * implements `PullLookupStore`; the container wires it, so the service never
 * touches the db and no row type crosses this boundary.
 */
export interface PullLookupStore {
  /** Repo id for a GitHub `owner/name` in the workspace (case-insensitive), or undefined. */
  findRepoId(workspaceId: string, fullName: string): Promise<string | undefined>;
  /** The imported PR `number` of a repo, or undefined when not imported yet. */
  findPull(workspaceId: string, repoId: string, number: number): Promise<PrRef | undefined>;
}

export interface PullLookupDeps {
  store: PullLookupStore;
}
