import type {
  Agent,
  BlastRadius,
  ConventionList,
  PrRef,
  Repo,
  ReviewRunResponse,
  RunResult,
  RunSummary,
} from '@devdigest/shared';

/**
 * Port to the local DevDigest API. Tool handlers depend on this interface only;
 * `http-client.ts` implements it with `fetch`, tests with an in-memory fake.
 *
 * Every method throws `ApiError` (non-2xx or a body that fails its contract) or
 * `ApiUnavailableError` (connection refused / timeout) from `domain/errors.ts`.
 * An aborted `signal` rejects with the abort reason.
 */

/** Item of `GET /pulls/:id/runs/active` (no shared contract exists for it). */
export interface ActiveRun {
  run_id: string;
  agent_id: string | null;
  agent_name: string | null;
  ran_at: string | null;
}

/** Response of `POST /repos/:id/poll`. */
export interface PollResult {
  synced: number;
}

export interface DevDigestApi {
  /** `GET /health` */
  health(signal?: AbortSignal): Promise<{ status: string }>;
  /** `GET /agents` — all agents of the workspace, enabled or not. */
  listAgents(signal?: AbortSignal): Promise<Agent[]>;
  /** `GET /repos` */
  listRepos(signal?: AbortSignal): Promise<Repo[]>;
  /** `GET /pulls/resolve?repo=&number=` — 404 `repo_not_found` / `pr_not_imported` (details.repo_id). */
  resolvePr(repo: string, number: number, signal?: AbortSignal): Promise<PrRef>;
  /** `POST /repos/:id/poll` — sync the repo's PR list from GitHub. */
  pollRepo(repoId: string, signal?: AbortSignal): Promise<PollResult>;
  /** `POST /pulls/:id/review {agentId}` — starts one run; returns before the LLM finishes. */
  startReview(prId: string, agentId: string, signal?: AbortSignal): Promise<ReviewRunResponse>;
  /** `GET /pulls/:id/runs/active` */
  activeRuns(prId: string, signal?: AbortSignal): Promise<ActiveRun[]>;
  /** `GET /pulls/:id/runs` — every run of the PR, newest first. */
  listRuns(prId: string, signal?: AbortSignal): Promise<RunSummary[]>;
  /** `GET /runs/:id` — run status + its review (null until done). */
  getRun(runId: string, signal?: AbortSignal): Promise<RunResult>;
  /** `GET /repos/:id/conventions` */
  listConventions(repoId: string, signal?: AbortSignal): Promise<ConventionList>;
  /** `GET /pulls/:id/blast` — impact map read from the repo index; 404 `not_found` for an unknown PR. */
  getBlast(prId: string, signal?: AbortSignal): Promise<BlastRadius>;
}
