import { clip, safeText, wrapUntrusted } from '../format/untrusted.js';

/**
 * Error model of the MCP server + the error catalog (plan "Error catalog").
 * Every message names the next step the calling model should take.
 *
 * `ApiError` / `ApiUnavailableError` are thrown by the HTTP adapter
 * (api/http-client.ts); they live here, in the inner layer, so domain code and
 * `toToolError` can map them without importing the adapter.
 */

export const STUDIO_URL = 'http://localhost:3000';

/** A user-facing outcome with its next step. `isError: false` = an expected, non-error state. */
export class ToolError extends Error {
  readonly isError: boolean;
  constructor(message: string, isError = true) {
    super(message);
    this.name = 'ToolError';
    this.isError = isError;
  }
}

/** The API answered with a non-2xx status (or a 2xx body that failed its contract). */
export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: Record<string, unknown> | undefined;
  constructor(code: string, status: number, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

/** The API could not be reached (connection refused, DNS, timeout). */
export class ApiUnavailableError extends Error {
  readonly url: string;
  constructor(url: string, cause?: unknown) {
    super(`DevDigest API is not reachable at ${url}`, { cause });
    this.name = 'ApiUnavailableError';
    this.url = url;
  }
}

/** Plain-text tool result; structurally compatible with the SDK's CallToolResult. */
export interface ToolResult {
  [key: string]: unknown;
  isError?: boolean;
  content: Array<{ type: 'text'; text: string }>;
}

export function textResult(text: string, isError = false): ToolResult {
  return isError ? { isError: true, content: [{ type: 'text', text }] } : { content: [{ type: 'text', text }] };
}

/** Echo of a caller-supplied value inside an error message: clipped, one line, no controls. */
function echo(value: unknown, max = 60): string {
  let text: string;
  try {
    text = typeof value === 'string' ? value : (JSON.stringify(value) ?? String(value));
  } catch {
    text = String(value);
  }
  return safeText(text, max, { oneLine: true });
}

// `scheme://user:token@` — credentials an API / git error might echo back.
const URL_USERINFO_RE = /(https?:\/\/)[^/@\s]+@/gi;
const PRE_ECHO_CHARS = 2_000;

/** Replace URL userinfo with `***`. Run on clipped text only. */
export function redactUserinfo(text: string): string {
  return text.replace(URL_USERINFO_RE, '$1***@');
}

/**
 * Text the API or a run supplied (run.error, API error messages, poll error
 * reasons): sanitized, credentials redacted, inside an `<untrusted>` block so
 * the calling model treats it as data. The catalog's next step stays outside.
 */
function untrustedEcho(label: 'devdigest-api-error' | 'devdigest-run-error', value: string, max = 300): string {
  // safeText clips before any regex; redaction runs after NFKC + control stripping,
  // so zero-width or fullwidth chars can't hide a `user:token@` from it.
  const clean = redactUserinfo(safeText(value, PRE_ECHO_CHARS, { oneLine: true }));
  return wrapUntrusted(label, clip(clean, max));
}

const prRef = (repo: string, pr: number) => `${echo(repo, 140)}#${pr}`;

/** Error catalog. Values that come from callers or the API are clipped + one-lined. */
export const messages = {
  apiUnavailable: (url: string) =>
    `DevDigest API is not reachable at ${echo(url, 100)}. Start it with ./scripts/dev.sh (or \`pnpm dev\` in server/), then retry.`,
  badRepo: (got: unknown) =>
    `repo must be "owner/name" (GitHub owner and repository), got "${echo(got)}".`,
  badPr: () => 'pr must be a positive PR number.',
  badRunId: () => 'run_id must be the uuid returned by run_agent_on_pr.',
  repoNotFound: (repo: string) =>
    `Repository ${echo(repo, 140)} is not added to DevDigest. Add it in the DevDigest UI (Repositories) at ${STUDIO_URL}, wait for the clone, then retry.`,
  prNotImported: (repo: string, pr: number) =>
    `PR #${pr} of ${echo(repo, 140)} is not imported yet. Call run_agent_on_pr to import and review it.`,
  prNotFound: (repo: string, pr: number) =>
    `PR #${pr} of ${echo(repo, 140)} was not found in DevDigest — import it in DevDigest or check the number.`,
  /** `reason` = the API's poll error (untrusted); omitted → the PR is just not among the synced open PRs. */
  prNotOnGitHub: (repo: string, pr: number, reason?: string) =>
    reason === undefined
      ? `PR #${pr} was not found on GitHub for ${echo(repo, 140)}: it is not among the open PRs synced from GitHub. Check the PR number or set a GitHub token in DevDigest Settings.`
      : `PR #${pr} was not found on GitHub for ${echo(repo, 140)}, or GitHub is not connected. Reason:\n${untrustedEcho('devdigest-api-error', reason, 200)}\nCheck the PR number or set a GitHub token in DevDigest Settings.`,
  agentNotFound: (agent: string) => `Agent "${echo(agent)}" not found. Call list_agents to see valid agents.`,
  agentAmbiguous: (agent: string, ids: readonly string[]) =>
    `Agent name "${echo(agent)}" matches several agents (ids ${ids.map((id) => echo(id, 40)).join(', ')}). Pass the id.`,
  agentDisabled: (agent: string) =>
    `Agent "${echo(agent)}" is disabled. Enable it in DevDigest → Agents, or pick one from list_agents.`,
  rateLimited: () =>
    'Review rate limit reached (10 runs per minute). Wait a minute, or call get_findings to read an existing review.',
  runFailed: (runId: string, error: string | null | undefined) =>
    `Review run ${echo(runId, 40)} failed. Run error:\n${untrustedEcho('devdigest-run-error', error ?? 'unknown error')}\nIf it mentions a missing key, set the model API key in DevDigest Settings; then retry run_agent_on_pr.`,
  runCancelled: (runId: string) =>
    `Review run ${echo(runId, 40)} was cancelled. Start a new one with run_agent_on_pr.`,
  runOtherPr: (runId: string, repo: string, pr: number) =>
    `Run ${echo(runId, 40)} belongs to a different PR. Omit run_id to get the latest review of ${prRef(repo, pr)}.`,
  noAgents: () => `No agents configured. Create one in DevDigest → Agents (${STUDIO_URL}).`,
  noAcceptedConventions: (repo: string) =>
    `No accepted conventions for ${echo(repo, 140)}. Extract them in DevDigest → Repo → Conventions, or pass include_pending=true.`,
  waitBudget: (runId: string, seconds: number) =>
    `Review run ${echo(runId, 40)} is still running after ${Math.round(seconds)} s. Call get_findings with repo, pr and run_id="${echo(runId, 40)}" in about a minute.`,
  noFinishedRun: (repo: string, pr: number, agent?: string) =>
    `No finished review for ${prRef(repo, pr)}${agent ? ` by ${echo(agent)}` : ''}. Call run_agent_on_pr to start one.`,
  runStillRunning: (runId: string) => `Run ${echo(runId, 40)} is still running. Retry get_findings in about 30 s.`,
  apiError: (code: string, message: string) =>
    `DevDigest API error ${echo(code, 60)}:\n${untrustedEcho('devdigest-api-error', message)}\nCheck the API terminal logs.`,
  internal: (message: string) => `DevDigest MCP error: ${echo(message, 300)}. Check the MCP server log (stderr).`,
} as const;

/** What the tool was working on, so API errors can name the repo / PR in their message. */
export interface ErrorContext {
  repo?: string;
  pr?: number;
}

function detailString(details: Record<string, unknown> | undefined, key: string): string | undefined {
  const value = details?.[key];
  return typeof value === 'string' ? value : undefined;
}

/** Map any thrown value to a text tool result with a next step. Never throws. */
export function toToolError(err: unknown, ctx: ErrorContext = {}): ToolResult {
  if (err instanceof ToolError) return textResult(err.message, err.isError);
  if (err instanceof ApiUnavailableError) return textResult(messages.apiUnavailable(err.url), true);
  if (err instanceof ApiError) {
    if (err.status === 429) return textResult(messages.rateLimited(), true);
    if (err.code === 'repo_not_found') {
      const repo = ctx.repo ?? detailString(err.details, 'repo') ?? 'this repository';
      return textResult(messages.repoNotFound(repo), true);
    }
    if (err.code === 'pr_not_imported' && ctx.repo !== undefined && ctx.pr !== undefined) {
      return textResult(messages.prNotImported(ctx.repo, ctx.pr), true);
    }
    return textResult(messages.apiError(err.code, err.message), true);
  }
  const message = err instanceof Error ? err.message : String(err);
  return textResult(messages.internal(message), true);
}
