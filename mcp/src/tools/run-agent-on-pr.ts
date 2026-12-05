import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { PrRef } from '@devdigest/shared';
import { z } from 'zod';
import type { DevDigestApi } from '../api/ports.js';
import { resolveAgent } from '../domain/agents.js';
import { parsePr, parseRepo } from '../domain/args.js';
import { ApiError, type ErrorContext, ToolError, messages, textResult } from '../domain/errors.js';
import { abortableSleep, waitForRun } from '../domain/wait.js';
import { limit, pr, repo, responseFormat, severityMin } from './_args.js';
import { renderFinishedRun } from './_runs.js';
import { type ToolDeps, guard } from './_tool.js';

export const RUN_AGENT_ON_PR = 'run_agent_on_pr';

const ATTACHED_NOTE = 'Attached to a review of this agent that was already running; no new run was started.';

function repoIdOf(err: ApiError): string | undefined {
  const value = err.details?.repo_id;
  return typeof value === 'string' ? value : undefined;
}

/**
 * Resolve owner/name#N to internal ids. A PR the API has not imported yet is
 * synced once from GitHub (`POST /repos/:id/poll`) and resolved again; a repo
 * that is not added is never auto-added (the error points to the UI).
 */
async function resolveOrImport(
  api: DevDigestApi,
  repoName: string,
  prNumber: number,
  signal: AbortSignal,
): Promise<PrRef> {
  try {
    return await api.resolvePr(repoName, prNumber, signal);
  } catch (err) {
    if (!(err instanceof ApiError) || err.code !== 'pr_not_imported') throw err;
    const repoId = repoIdOf(err);
    if (!repoId) throw err;
    try {
      await api.pollRepo(repoId, signal);
    } catch (pollErr) {
      if (pollErr instanceof ApiError && pollErr.status !== 429) {
        throw new ToolError(messages.prNotOnGitHub(repoName, prNumber, pollErr.message));
      }
      throw pollErr;
    }
  }
  try {
    return await api.resolvePr(repoName, prNumber, signal);
  } catch (err) {
    if (err instanceof ApiError && err.code === 'pr_not_imported') {
      throw new ToolError(messages.prNotOnGitHub(repoName, prNumber));
    }
    throw err;
  }
}

/** The run a call will wait for; `joined` = it was already running before this call. */
interface StartedRun {
  runId: string;
  joined: boolean;
}

/**
 * Join the in-flight run of this agent on this PR, or start one. Runs without
 * the caller's signal: the promise may be shared with a parallel call, and one
 * client cancelling must not fail the other.
 */
async function joinOrStart(api: DevDigestApi, prId: string, agentId: string): Promise<StartedRun> {
  const active = await api.activeRuns(prId);
  const inFlight = active.find((r) => r.agent_id === agentId);
  if (inFlight) return { runId: inFlight.run_id, joined: true };
  const started = await api.startReview(prId, agentId);
  const run = started.runs.find((r) => r.agent_id === agentId) ?? started.runs[0];
  if (!run) throw new ApiError('bad_response', 200, 'POST /pulls/:id/review started no run');
  return { runId: run.run_id, joined: false };
}

export function registerRunAgentOnPr(server: McpServer, deps: ToolDeps): void {
  const now = deps.clock?.now ?? Date.now;
  const sleep = deps.clock?.sleep ?? abortableSleep;
  // Single-flight per `prId:agentId`: parallel calls for the same PR + agent share
  // one start, so they can't both pass the active-runs check and pay for two runs.
  const starting = new Map<string, Promise<StartedRun>>();

  const startOnce = (api: DevDigestApi, prId: string, agentId: string): Promise<{ run: StartedRun; shared: boolean }> => {
    const key = `${prId}:${agentId}`;
    const pending = starting.get(key);
    if (pending) return pending.then((run) => ({ run, shared: true }));
    const promise = joinOrStart(api, prId, agentId);
    starting.set(key, promise);
    const clear = () => {
      if (starting.get(key) === promise) starting.delete(key);
    };
    promise.then(clear, clear);
    return promise.then((run) => ({ run, shared: false }));
  };

  server.registerTool(
    RUN_AGENT_ON_PR,
    {
      title: 'Review a pull request with a DevDigest agent',
      description:
        'Reviews a GitHub pull request (PR) with one DevDigest agent and waits for the result: starts the run, waits, returns the findings. ' +
        'Use when the user asks to review, check or audit a PR; it imports the PR if missing. ' +
        'Starts a paid LLM run, rate-limited to 10 per minute; if the review takes longer than about two minutes it returns a run_id to read later with get_findings. ' +
        'Returns the verdict, score, merge gate and findings (severity, file:line, title, short message).',
      inputSchema: {
        repo,
        pr,
        agent: z.string().describe('Agent name or id from list_agents.'),
        severity_min: severityMin,
        limit,
        response_format: responseFormat,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args, extra) => {
      const ctx: ErrorContext = {};
      return guard(ctx, async () => {
        const target = parseRepo(args.repo);
        ctx.repo = target.fullName;
        const prNumber = parsePr(args.pr);
        ctx.pr = prNumber;
        const { api, config } = deps;
        const signal = extra.signal;

        const agents = await api.listAgents(signal);
        const agent = resolveAgent(agents, args.agent);
        const ref = await resolveOrImport(api, target.fullName, prNumber, signal);

        // An in-flight run of the same agent is joined instead of paying for a second one.
        const { run: started, shared } = await startOnce(api, ref.pr_id, agent.id);
        const runId = started.runId;
        const joined = started.joined || shared;

        const progressToken = extra._meta?.progressToken;
        const start = now();
        const outcome = await waitForRun(api, runId, {
          budgetMs: config.waitMs,
          pollMs: config.pollMs,
          signal,
          now,
          sleep,
          onProgress:
            progressToken === undefined
              ? undefined
              : (p) =>
                  extra.sendNotification({
                    method: 'notifications/progress',
                    params: {
                      progressToken,
                      progress: p.poll,
                      message: `Review ${p.status}, ${Math.round(p.elapsedMs / 1000)} s of up to ${Math.round(p.budgetMs / 1000)} s`,
                    },
                  }),
        });

        // Budget spent or client cancelled: the run keeps going server-side; hand back its id.
        if (outcome.state === 'timeout') return textResult(messages.waitBudget(runId, outcome.waitedMs / 1000));
        if (outcome.state === 'aborted') return textResult(messages.waitBudget(runId, (now() - start) / 1000));

        return renderFinishedRun(
          outcome.result,
          { repo: target.fullName, pr: prNumber, severityMin: args.severity_min, format: args.response_format, limit: args.limit },
          agents,
          joined ? ATTACHED_NOTE : undefined,
          config.structured,
        );
      });
    },
  );
}
