import type {
  FeatureModelChoice,
  GitClient,
  LLMProvider,
  OnboardingTour,
  Provider,
} from '@devdigest/shared';

/**
 * Ports of the onboarding tour use cases (M5). The repository implements
 * `OnboardingStore`; git, repo-intel, the tokenizer, the model and the job
 * queue are wired in platform/container.ts. No row types cross these ports.
 */

/** The repo fields the tour needs. */
export interface TourRepo {
  id: string;
  workspaceId: string;
  owner: string;
  name: string;
}

/** The stored tour row. `tour` is null when the jsonb no longer parses (AC-10). */
export interface StoredTour {
  tour: OnboardingTour | null;
  lastError: string | null;
  /** ISO timestamp. */
  lastErrorAt: string | null;
}

export interface OnboardingStore {
  /** The repo when it belongs to the workspace, else undefined. */
  getRepo(workspaceId: string, repoId: string): Promise<TourRepo | undefined>;
  getTour(repoId: string): Promise<StoredTour | undefined>;
  /**
   * Replace the repo's tour in one write and clear `last_error` (AC-4).
   * False when the repo no longer exists (deleted mid-job, EC-21).
   */
  saveTour(repoId: string, tour: OnboardingTour): Promise<boolean>;
  /** Record why the last generation failed; the stored tour is untouched (AC-5). */
  recordFailure(repoId: string, reason: string): Promise<void>;
  /** Id of a queued / running generation job for the repo scheduled at or after `since`, else null. */
  findActiveJob(repoId: string, since: Date): Promise<string | null>;
}

/** The repo-intel index state fields the tour reads (structural view of `IndexState`). */
export interface TourIndexState {
  status: 'full' | 'partial' | 'degraded' | 'failed';
  lastIndexedSha: string;
  reason?: string | undefined;
  filesIndexed: number;
}

/** The repo-intel reads the tour uses (a narrow view of the `RepoIntel` facade). */
export interface TourIntel {
  getIndexState(repoId: string): Promise<TourIndexState>;
  getTopFilesByRank(repoId: string, n: number): Promise<string[]>;
  getCriticalPaths(repoId: string): Promise<string[][]>;
  getEndpoints(repoId: string, limit: number): Promise<Array<{ file: string; endpoints: string[] }>>;
}

/** The git reads the tour uses, at the index commit. */
export type TourGit = Pick<GitClient, 'listFiles' | 'readBlob'>;

export interface TokenCounter {
  count(text: string): number;
}

/** Fire-and-forget enqueue; the container swallows the job's `done` rejection. */
export interface TourJobs {
  enqueue(workspaceId: string, payload: { workspaceId: string; repoId: string }): Promise<{ id: string }>;
}

export interface OnboardingDeps {
  store: OnboardingStore;
  git: TourGit;
  intel: TourIntel;
  tokens: TokenCounter;
  /** The workspace's `onboarding` feature model, else the registry default. */
  resolveModel: (workspaceId: string) => Promise<FeatureModelChoice>;
  llm: (provider: Provider) => Promise<LLMProvider>;
  /** `onboarding.system.md`. */
  systemPrompt: () => Promise<string>;
  /** Untrusted-delimiter wrapper (platform/prompt.ts#wrapUntrusted). */
  wrap: (label: string, content: string) => string;
  jobs: TourJobs;
  /** Model call timeout (ONBOARDING_LIMITS.modelTimeoutMs in production). */
  timeoutMs: number;
  /** Clock (tests). */
  now?: () => Date;
}
