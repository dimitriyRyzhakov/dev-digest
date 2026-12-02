import type { Agent, RunResult, Severity } from '@devdigest/shared';
import { ToolError, messages, textResult, type ToolResult } from '../domain/errors.js';
import { DEFAULT_LIMIT, formatRunResultWithStructured, type ResponseFormat } from '../format/findings.js';

/** View options a run-reading tool got from its arguments. */
export interface RunViewArgs {
  repo: string;
  pr: number;
  severityMin: Severity;
  format: ResponseFormat;
  limit?: number;
}

/**
 * Text of a finished run (shared by run_agent_on_pr and get_findings), plus the
 * same run as `structuredContent` when `structured` is on (DEVDIGEST_MCP_STRUCTURED),
 * so clients such as MCP Inspector render a tree.
 * No `outputSchema` is declared: the SDK would then reject the plain-text
 * non-error results (run still running, wait budget spent).
 * failed / cancelled runs become catalog errors; `agents` supplies the gate
 * policy (`ci_fail_on`) of the run's agent when it still exists.
 */
export function renderFinishedRun(
  result: RunResult,
  args: RunViewArgs,
  agents: readonly Pick<Agent, 'id' | 'name' | 'ci_fail_on'>[],
  prefix?: string,
  structuredOutput = false,
): ToolResult {
  const { run } = result;
  if (run.status === 'failed') throw new ToolError(messages.runFailed(run.run_id, run.error));
  if (run.status === 'cancelled') throw new ToolError(messages.runCancelled(run.run_id));

  const agent = agents.find((a) => a.id === run.agent_id);
  const { text, structured } = formatRunResultWithStructured(result, {
    repo: args.repo,
    pr: args.pr,
    format: args.format,
    limit: args.limit ?? DEFAULT_LIMIT[args.format],
    severityMin: args.severityMin,
    policy: agent?.ci_fail_on ?? null,
    ...(agent ? { agentName: agent.name } : {}),
  });
  const base = textResult(prefix ? `${prefix}\n${text}` : text);
  if (!structuredOutput) return base;
  return { ...base, structuredContent: prefix ? { ...structured, attached: prefix } : structured };
}
