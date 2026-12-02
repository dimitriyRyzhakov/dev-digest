import { z } from 'zod';

/**
 * Runtime config of the MCP server, parsed from env once at startup.
 *
 * Local-first: the server talks ONLY to the DevDigest API on this machine, so
 * `DEVDIGEST_API_URL` must point at a loopback host. Anything else is rejected
 * (an off-host URL would ship PR findings to a third party).
 */

export const DEFAULT_API_URL = 'http://127.0.0.1:3001';
export const WAIT_MS = { default: 110_000, min: 10_000, max: 600_000 } as const;
export const POLL_MS = { default: 2_000, min: 500, max: 10_000 } as const;

export interface McpConfig {
  /** Origin of the local API, no trailing slash (e.g. `http://127.0.0.1:3001`). */
  apiUrl: string;
  /** How long run_agent_on_pr waits for a run before returning its run_id. */
  waitMs: number;
  /** Poll interval of GET /runs/:id while waiting. */
  pollMs: number;
  /** Register the get_blast_radius stub (off by default). */
  blastRadius: boolean;
  /**
   * Also return review runs as `structuredContent` (a JSON tree in MCP Inspector).
   * Off by default: LLM clients may forward both text and JSON (≈2× tokens), and
   * the JSON carries PR text without the `<untrusted>` wrapper.
   */
  structured: boolean;
}

export type ConfigResult = { ok: true; config: McpConfig } | { ok: false; error: string };

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const IPV4_LOOPBACK_RE = /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;

export function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return LOOPBACK_HOSTS.has(host) || IPV4_LOOPBACK_RE.test(host);
}

const intString = z
  .string()
  .trim()
  .regex(/^\d{1,9}$/, 'must be a whole number of milliseconds');

const EnvSchema = z.object({
  DEVDIGEST_API_URL: z.string().trim().min(1).optional(),
  DEVDIGEST_MCP_WAIT_MS: intString.optional(),
  DEVDIGEST_MCP_POLL_MS: intString.optional(),
  DEVDIGEST_MCP_BLAST_RADIUS: z.string().trim().optional(),
  DEVDIGEST_MCP_STRUCTURED: z.string().trim().optional(),
});

function isOn(value: string | undefined): boolean {
  const flag = (value ?? '').toLowerCase();
  return flag === '1' || flag === 'true';
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function parseApiUrl(raw: string | undefined): { ok: true; url: string } | { ok: false; error: string } {
  const value = raw ?? DEFAULT_API_URL;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, error: 'DEVDIGEST_API_URL is not a valid URL.' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, error: 'DEVDIGEST_API_URL must use http or https.' };
  }
  if (url.username || url.password) {
    return { ok: false, error: 'DEVDIGEST_API_URL must not contain credentials.' };
  }
  if (!isLoopbackHost(url.hostname)) {
    return {
      ok: false,
      error: `DEVDIGEST_API_URL must point at this machine (localhost, 127.0.0.1 or [::1]), got host "${url.hostname.slice(0, 100)}".`,
    };
  }
  if (url.pathname !== '/' || url.search || url.hash) {
    return { ok: false, error: 'DEVDIGEST_API_URL must be an origin only, e.g. http://127.0.0.1:3001.' };
  }
  return { ok: true, url: url.origin };
}

/** Pure: env → config or a one-line error. No I/O. */
export function parseConfig(env: Record<string, string | undefined>): ConfigResult {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, error: `${issue?.path.join('.') ?? 'env'} ${issue?.message ?? 'is invalid'}.` };
  }
  const e = parsed.data;
  const api = parseApiUrl(e.DEVDIGEST_API_URL);
  if (!api.ok) return api;

  const wait = e.DEVDIGEST_MCP_WAIT_MS ? Number(e.DEVDIGEST_MCP_WAIT_MS) : WAIT_MS.default;
  const poll = e.DEVDIGEST_MCP_POLL_MS ? Number(e.DEVDIGEST_MCP_POLL_MS) : POLL_MS.default;

  return {
    ok: true,
    config: {
      apiUrl: api.url,
      waitMs: clamp(wait, WAIT_MS.min, WAIT_MS.max),
      pollMs: clamp(poll, POLL_MS.min, POLL_MS.max),
      blastRadius: isOn(e.DEVDIGEST_MCP_BLAST_RADIUS),
      structured: isOn(e.DEVDIGEST_MCP_STRUCTURED),
    },
  };
}

/**
 * Startup entry: parse `process.env`; on error write ONE line to stderr and
 * exit 1. stdout is reserved for JSON-RPC, so nothing is ever printed there.
 */
export function loadConfig(env: Record<string, string | undefined> = process.env): McpConfig {
  const result = parseConfig(env);
  if (!result.ok) {
    process.stderr.write(`devdigest-mcp: ${result.error}\n`);
    process.exit(1);
  }
  return result.config;
}
