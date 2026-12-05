import type { DevDigestApi } from '../api/ports.js';
import type { McpConfig } from '../config.js';
import { type ErrorContext, type ToolResult, toToolError } from '../domain/errors.js';

/** Time source of the wait loop; injected by tests. */
export interface Clock {
  now: () => number;
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
}

/** What every tool handler needs. Built once by `createServer`. */
export interface ToolDeps {
  api: DevDigestApi;
  config: McpConfig;
  clock?: Partial<Clock>;
}

/**
 * Run a handler body and turn anything it throws into a text result with a
 * next step. `ctx` is filled by the handler as it validates arguments, so API
 * errors can name the repo / PR. Never throws.
 */
export async function guard(
  ctx: ErrorContext,
  body: () => Promise<ToolResult>,
): Promise<ToolResult> {
  try {
    return await body();
  } catch (err) {
    return toToolError(err, ctx);
  }
}
