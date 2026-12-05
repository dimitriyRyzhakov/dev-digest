import { z } from 'zod';
import {
  Agent,
  BlastRadius,
  ConventionList,
  PrRef,
  Repo,
  ReviewRunResponse,
  RunResult,
  RunSummary,
} from '@devdigest/shared';
import { ApiError, ApiUnavailableError } from '../domain/errors.js';
import type { ActiveRun, DevDigestApi, PollResult } from './ports.js';

/**
 * `fetch` adapter of the `DevDigestApi` port — the ONLY file in mcp/ that does
 * network I/O. It talks to the local API only (`baseUrl` is the loopback
 * origin checked by config.ts) and parses every 2xx body with its contract.
 */

export const REQUEST_TIMEOUT_MS = 15_000;
/** `POST /repos/:id/poll` lists PRs on GitHub, so it gets a longer budget. */
export const POLL_TIMEOUT_MS = 60_000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Error bodies are read only for the envelope; never keep more than this. */
const MAX_ERROR_MESSAGE = 500;

const ErrorEnvelope = z.object({
  error: z.object({
    code: z.string(),
    message: z.string().optional(),
    details: z.unknown().optional(),
  }),
});

const ActiveRunSchema = z.object({
  run_id: z.string(),
  agent_id: z.string().nullable(),
  agent_name: z.string().nullable(),
  ran_at: z.string().nullable(),
});
const PollResultSchema = z.object({ synced: z.number().int() }).passthrough();
const HealthSchema = z.object({ status: z.string() });

export interface HttpApiOptions {
  /** Loopback origin, e.g. `http://127.0.0.1:3001` (no trailing slash). */
  baseUrl: string;
  /** Injected in tests; defaults to the global `fetch`. */
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

interface RequestSpec<T> {
  method: 'GET' | 'POST';
  path: string;
  query?: Record<string, string>;
  body?: unknown;
  schema: z.ZodType<T, z.ZodTypeDef, unknown>;
  signal?: AbortSignal;
  timeoutMs?: number;
}

/** Path segments are only ever validated uuids (never caller text). */
function idSegment(id: string, what: string): string {
  if (!UUID_RE.test(id)) throw new ApiError('invalid_id', 400, `Refusing to call the API with a non-uuid ${what}.`);
  return encodeURIComponent(id);
}

function toDetails(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export function createHttpApi(opts: HttpApiOptions): DevDigestApi {
  const baseUrl = opts.baseUrl.replace(/\/+$/, '');
  const fetchImpl = opts.fetchImpl ?? fetch;
  const defaultTimeout = opts.timeoutMs ?? REQUEST_TIMEOUT_MS;

  async function request<T>(spec: RequestSpec<T>): Promise<T> {
    const url = new URL(spec.path, `${baseUrl}/`);
    if (spec.query) url.search = new URLSearchParams(spec.query).toString();

    const timeout = AbortSignal.timeout(spec.timeoutMs ?? defaultTimeout);
    const signal = spec.signal ? AbortSignal.any([spec.signal, timeout]) : timeout;
    const headers: Record<string, string> = { accept: 'application/json' };
    let body: string | undefined;
    if (spec.body !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(spec.body);
    }

    let res: Response;
    let text: string;
    try {
      res = await fetchImpl(url, { method: spec.method, headers, body, signal, redirect: 'error' });
      text = await res.text();
    } catch (err) {
      // The MCP client cancelled: surface the abort, not "API down".
      if (spec.signal?.aborted) throw spec.signal.reason ?? err;
      throw new ApiUnavailableError(baseUrl, err);
    }

    let json: unknown;
    let jsonOk = true;
    try {
      json = text.length > 0 ? JSON.parse(text) : undefined;
    } catch {
      jsonOk = false;
    }

    if (!res.ok) {
      const envelope = jsonOk ? ErrorEnvelope.safeParse(json) : undefined;
      if (envelope?.success) {
        const { code, message, details } = envelope.data.error;
        throw new ApiError(
          code,
          res.status,
          (message ?? `HTTP ${res.status}`).slice(0, MAX_ERROR_MESSAGE),
          toDetails(details),
        );
      }
      throw new ApiError(res.status === 429 ? 'rate_limited' : `http_${res.status}`, res.status, `HTTP ${res.status}`);
    }

    if (!jsonOk) throw new ApiError('bad_response', res.status, `${spec.method} ${spec.path} returned malformed JSON`);
    const parsed = spec.schema.safeParse(json);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const where = issue ? ` at ${issue.path.join('.') || '(root)'}` : '';
      throw new ApiError(
        'bad_response',
        res.status,
        `${spec.method} ${spec.path} returned an unexpected body${where}; the API and MCP server versions may differ`,
      );
    }
    return parsed.data;
  }

  return {
    health: async (signal) => request({ method: 'GET', path: '/health', schema: HealthSchema, signal }),

    listAgents: async (signal) => request({ method: 'GET', path: '/agents', schema: z.array(Agent), signal }),

    listRepos: async (signal) => request({ method: 'GET', path: '/repos', schema: z.array(Repo), signal }),

    resolvePr: async (repo, number, signal) =>
      request({
        method: 'GET',
        path: '/pulls/resolve',
        query: { repo, number: String(number) },
        schema: PrRef,
        signal,
      }),

    pollRepo: async (repoId, signal): Promise<PollResult> =>
      request({
        method: 'POST',
        path: `/repos/${idSegment(repoId, 'repo id')}/poll`,
        schema: PollResultSchema,
        signal,
        timeoutMs: Math.max(defaultTimeout, POLL_TIMEOUT_MS),
      }),

    startReview: async (prId, agentId, signal) =>
      request({
        method: 'POST',
        path: `/pulls/${idSegment(prId, 'PR id')}/review`,
        body: { agentId: idSegment(agentId, 'agent id') },
        schema: ReviewRunResponse,
        signal,
      }),

    activeRuns: async (prId, signal): Promise<ActiveRun[]> =>
      request({
        method: 'GET',
        path: `/pulls/${idSegment(prId, 'PR id')}/runs/active`,
        schema: z.array(ActiveRunSchema),
        signal,
      }),

    listRuns: async (prId, signal) =>
      request({
        method: 'GET',
        path: `/pulls/${idSegment(prId, 'PR id')}/runs`,
        schema: z.array(RunSummary),
        signal,
      }),

    getRun: async (runId, signal) =>
      request({ method: 'GET', path: `/runs/${idSegment(runId, 'run id')}`, schema: RunResult, signal }),

    listConventions: async (repoId, signal) =>
      request({
        method: 'GET',
        path: `/repos/${idSegment(repoId, 'repo id')}/conventions`,
        schema: ConventionList,
        signal,
      }),

    getBlast: async (prId, signal) =>
      request({
        method: 'GET',
        path: `/pulls/${idSegment(prId, 'PR id')}/blast`,
        schema: BlastRadius,
        signal,
      }),
  };
}
