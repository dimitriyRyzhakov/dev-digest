import type { RunResult } from '@devdigest/shared';

/**
 * Poll a review run until it is terminal, the wait budget runs out, or the
 * MCP client cancels. Cancelling only stops polling — the DevDigest run keeps
 * going and can be read later with get_findings (plan Q6).
 */

/** The one API call waiting needs; `DevDigestApi` (api/ports.ts) satisfies it structurally. */
export interface RunReader {
  getRun(runId: string, signal?: AbortSignal): Promise<RunResult>;
}

export type TerminalStatus = 'done' | 'failed' | 'cancelled';

export type WaitOutcome =
  | { state: TerminalStatus; result: RunResult }
  /** Budget spent; `result` = last poll. */
  | { state: 'timeout'; result: RunResult; waitedMs: number }
  /** The MCP client cancelled the tool call. */
  | { state: 'aborted' };

export interface WaitProgress {
  /** 1-based poll number. */
  poll: number;
  elapsedMs: number;
  budgetMs: number;
  status: string;
}

export interface WaitOptions {
  budgetMs: number;
  pollMs: number;
  signal?: AbortSignal;
  /** Called after every non-terminal poll (→ notifications/progress). Errors are ignored. */
  onProgress?: (p: WaitProgress) => void | Promise<void>;
  /** Injected for tests. Must resolve early when `signal` aborts. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  now?: () => number;
}

const TERMINAL: ReadonlySet<string> = new Set<TerminalStatus>(['done', 'failed', 'cancelled']);

export function isTerminal(status: string | null | undefined): status is TerminalStatus {
  return status != null && TERMINAL.has(status);
}

export function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function waitForRun(api: RunReader, runId: string, opts: WaitOptions): Promise<WaitOutcome> {
  const sleep = opts.sleep ?? abortableSleep;
  const now = opts.now ?? Date.now;
  const { signal } = opts;
  const pollMs = Math.max(1, opts.pollMs);
  const start = now();

  for (let poll = 1; ; poll += 1) {
    if (signal?.aborted) return { state: 'aborted' };
    let result: RunResult;
    try {
      result = await api.getRun(runId, signal);
    } catch (err) {
      if (signal?.aborted) return { state: 'aborted' };
      throw err;
    }
    const status = result.run.status;
    if (isTerminal(status)) return { state: status, result };

    const elapsedMs = now() - start;
    if (opts.onProgress) {
      try {
        await opts.onProgress({ poll, elapsedMs, budgetMs: opts.budgetMs, status: status ?? 'unknown' });
      } catch {
        // progress is best-effort; a closed client must not fail the wait
      }
    }
    const remaining = opts.budgetMs - elapsedMs;
    if (remaining <= 0) return { state: 'timeout', result, waitedMs: elapsedMs };

    await sleep(Math.min(pollMs, remaining), signal);
    if (signal?.aborted) return { state: 'aborted' };
  }
}
