import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { matchAgent } from '../domain/agents.js';
import { parsePr, parseRepo, parseRunId } from '../domain/args.js';
import { type ErrorContext, ToolError, messages } from '../domain/errors.js';
import { limit, pr, repo, responseFormat, severityMin } from './_args.js';
import { renderFinishedRun } from './_runs.js';
import { type ToolDeps, guard } from './_tool.js';

export const GET_FINDINGS = 'get_findings';

export function registerGetFindings(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    GET_FINDINGS,
    {
      title: 'Get findings of a finished DevDigest review',
      description:
        'Returns the verdict and findings of an already finished DevDigest review of a pull request, without starting a new run. ' +
        'Use it to re-read or filter review results, or to collect a run that run_agent_on_pr left running. ' +
        'Defaults to the latest finished run for the PR, optionally of one agent; pass run_id for a specific run. ' +
        'Returns the same compact verdict and findings list as run_agent_on_pr.',
      inputSchema: {
        repo,
        pr,
        agent: z.string().optional().describe('Only runs of this agent (name or id).'),
        run_id: z.string().optional().describe('Exact run id returned by run_agent_on_pr.'),
        severity_min: severityMin,
        limit,
        response_format: responseFormat,
      },
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args, extra) => {
      const ctx: ErrorContext = {};
      return guard(ctx, async () => {
        const target = parseRepo(args.repo);
        ctx.repo = target.fullName;
        const prNumber = parsePr(args.pr);
        ctx.pr = prNumber;
        const wantedRun = args.run_id?.trim() ? parseRunId(args.run_id) : undefined;
        const wantedAgent = args.agent?.trim() ? args.agent.trim() : undefined;
        const { api } = deps;
        const signal = extra.signal;

        // Read tools never sync: a missing PR maps to "call run_agent_on_pr".
        const ref = await api.resolvePr(target.fullName, prNumber, signal);
        const [agents, runs] = await Promise.all([api.listAgents(signal), api.listRuns(ref.pr_id, signal)]);

        let agentId: string | undefined;
        if (wantedAgent !== undefined) {
          // Disabled agents still have readable history, so only not_found / ambiguous fail.
          const match = matchAgent(agents, wantedAgent);
          if (match.kind === 'not_found') throw new ToolError(messages.agentNotFound(wantedAgent));
          if (match.kind === 'ambiguous') throw new ToolError(messages.agentAmbiguous(wantedAgent, match.ids));
          agentId = match.agent.id;
        }

        let runId: string;
        if (wantedRun !== undefined) {
          if (!runs.some((r) => r.run_id === wantedRun)) {
            throw new ToolError(messages.runOtherPr(wantedRun, target.fullName, prNumber));
          }
          runId = wantedRun;
        } else {
          const ofAgent = agentId === undefined ? runs : runs.filter((r) => r.agent_id === agentId);
          const done = ofAgent.find((r) => r.status === 'done');
          if (!done) {
            const running = ofAgent.find((r) => r.status === 'running');
            if (running) throw new ToolError(messages.runStillRunning(running.run_id), false);
            throw new ToolError(messages.noFinishedRun(target.fullName, prNumber, wantedAgent), false);
          }
          runId = done.run_id;
        }

        const result = await api.getRun(runId, signal);
        if (result.run.status === 'running' || result.run.status === null) {
          throw new ToolError(messages.runStillRunning(runId), false);
        }
        return renderFinishedRun(
          result,
          {
            repo: target.fullName,
            pr: prNumber,
            severityMin: args.severity_min,
            format: args.response_format,
            limit: args.limit,
          },
          agents,
          undefined,
          deps.config.structured,
        );
      });
    },
  );
}
