import type {
  CiFile,
  CiInstallation,
  CiRun,
  CiRunStatus,
  GitHubClient,
  Verdict,
} from '@devdigest/shared';
import type { CiAgent, CiSkill } from './domain.js';

/**
 * Ports of the CI export / import use cases (M6). `CiStore` is implemented by
 * the module's repository; the rest is wired in platform/container.ts.
 */

export type CiInstallState = 'pr_open' | 'active' | 'removed';

export interface CiRepo {
  owner: string;
  name: string;
  fullName: string;
}

/** An installation as the import reads it. */
export interface CiInstallTarget {
  id: string;
  agentId: string;
  repo: CiRepo;
  manifestFile: string;
  installedAt: Date;
}

export interface SaveInstallation {
  agentId: string;
  /** "owner/name" of a repository imported in the workspace. */
  repo: string;
  agentVersion: number;
  manifestFile: string;
  state: CiInstallState;
  prUrl: string;
}

export interface ImportedRun {
  runId: string;
  attempt: number;
  agentId: string;
  repo: string;
  prNumber: number | null;
  status: CiRunStatus;
  verdict: Verdict | null;
  findingsCount: number | null;
  costUsd: number | null;
  durationMs: number | null;
  ranAt: Date;
  url: string;
}

export interface CiRunFilter {
  repo?: string;
  agentId?: string;
}

export interface CiStore {
  findRepo(workspaceId: string, fullName: string): Promise<CiRepo | undefined>;
  /** The repository's installation, whichever agent it belongs to. */
  installationFor(
    workspaceId: string,
    repo: string,
  ): Promise<{ agentId: string; manifestFile: string | null } | undefined>;
  /**
   * Create or update the repository's single installation. Another agent takes
   * the row over with a new `installed_at`; the same agent keeps it.
   */
  saveInstallation(workspaceId: string, input: SaveInstallation): Promise<void>;
  /** The agent's `pr_open` and `active` installations with their latest run. */
  listForAgent(workspaceId: string, agentId: string): Promise<CiInstallation[]>;
  /** Installations in any state whose repository is still imported. */
  listForImport(workspaceId: string): Promise<CiInstallTarget[]>;
  setState(id: string, state: CiInstallState, prUrl: string | null): Promise<void>;
  /** GitHub run id → imported attempt. */
  knownRuns(workspaceId: string, repo: string): Promise<Map<string, number>>;
  /** One row per GitHub run; a re-run updates it but never changes its agent. */
  upsertRun(workspaceId: string, run: ImportedRun): Promise<void>;
  /** Newest matching runs, at most `RUNS_LIMIT`. */
  listRuns(workspaceId: string, filter: CiRunFilter): Promise<CiRun[]>;
}

export interface CiDeps {
  store: CiStore;
  agents: {
    get(workspaceId: string, agentId: string): Promise<CiAgent | undefined>;
    /** Skills enabled both globally and for the agent, in order. */
    activeSkills(agentId: string): Promise<CiSkill[]>;
  };
  github: () => Promise<GitHubClient>;
  /** The built runner, or null when it does not exist. Read on every export. */
  readBundle: () => Promise<string | null>;
  zip: (files: Pick<CiFile, 'path' | 'contents'>[]) => Uint8Array;
  /** Inflate one text entry; throws when missing, over `maxBytes` or not UTF-8. */
  readZipText: (archive: Uint8Array, path: string, maxBytes: number) => string;
  /** Clock (tests). */
  now?: () => Date;
}
