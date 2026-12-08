import type {
  IntentTraceSnapshot,
  PrIntentRecord,
  ProjectContextEntry,
  ProjectContextUnavailable,
  ReviewRecord,
  RunEventKind,
  RunSummary,
  UnifiedDiff,
} from '@devdigest/shared';
import type { ProjectDoc, PromptIntent } from '@devdigest/reviewer-core';

/**
 * Ports the review run consumes from other modules, declared here (where they
 * are used) and wired in platform/container.ts — the executor never imports
 * another module's internals.
 */

/** The PR intent a run uses (M3): the persisted record + cache flag. */
export type ResolvedPrIntent = PrIntentRecord & { cached: boolean };

/** Logger surface the intent pre-step writes to (the fanned-out RunLogger). */
export interface IntentStepLog {
  info(msg: string): void;
  tool(msg: string): void;
  result(msg: string): void;
  error(msg: string): void;
  step<T>(label: string, fn: () => Promise<T>, opts?: { kind?: RunEventKind }): Promise<T>;
}

/** The PR fields the intent pre-step needs (no DB row types cross the port). */
export interface IntentPullInput {
  id: string;
  number: number;
  title: string;
  body: string | null;
  branch: string;
  headSha: string;
}

/** The repo fields the intent pre-step needs. */
export interface IntentRepoInput {
  owner: string;
  name: string;
  fullName: string;
  clonePath: string | null;
}

/** Shared review pre-step: classify the PR's intent once per run request (IntentService). */
export interface PrIntentResolver {
  resolveForReview(input: {
    workspaceId: string;
    pull: IntentPullInput;
    repo: IntentRepoInput;
    diff: UnifiedDiff;
    log: IntentStepLog;
  }): Promise<ResolvedPrIntent>;
  /** The engine's resolved intent block input. */
  toPromptIntent(intent: ResolvedPrIntent): PromptIntent;
  /** The run trace's `intent` snapshot. */
  toTraceSnapshot(intent: ResolvedPrIntent): IntentTraceSnapshot;
}

/** Log surface the project-context step writes to (the per-run RunLogger). */
export interface ProjectContextStepLog {
  info(msg: string): void;
  error(msg: string): void;
}

/** Inputs of the project-context step (M5); no DB row types cross the port. */
export interface ProjectContextRunInput {
  agentId: string;
  agentName: string;
  repo: { id: string; owner: string; name: string; clonePath: string | null };
  /** The PR's base branch; docs are read from its tip. */
  base: string;
  /** Skills this run sends, in link order. */
  sentSkills: { id: string; name: string }[];
  /** The PR's raw unified diff (headers only are read, for change warnings). */
  rawDiff: string;
}

/** Per-agent review step (M5): resolve the attached project docs for one run. */
export interface ProjectContextResolver {
  resolveForRun(
    input: ProjectContextRunInput,
    log: ProjectContextStepLog,
  ): Promise<{
    docs: ProjectDoc[];
    entries: ProjectContextEntry[];
    unavailable: ProjectContextUnavailable | null;
  }>;
}

/** Read side of a single run (`GET /runs/:id`); contract types only. */
export interface RunReadStore {
  /** The run's summary row, scoped to the workspace; undefined when absent there. */
  getRunSummary(workspaceId: string, runId: string): Promise<RunSummary | undefined>;
  /** The review (kind 'review') the run produced, with its findings. Not workspace-scoped:
   *  call only after `getRunSummary` found the run in the workspace. */
  reviewForRun(runId: string): Promise<ReviewRecord | undefined>;
}

export interface RunQueryDeps {
  runs: RunReadStore;
}
