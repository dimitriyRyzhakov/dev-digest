import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { textResult } from '../domain/errors.js';
import { formatAgents } from '../format/agents.js';
import { type ToolDeps, guard } from './_tool.js';

export const LIST_AGENTS = 'list_agents';

export function registerListAgents(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    LIST_AGENTS,
    {
      title: 'List DevDigest reviewer agents',
      description:
        'Lists the code-review agents configured in the local DevDigest studio. ' +
        'Call it first to get a valid agent name or id for run_agent_on_pr and get_findings. ' +
        'Shows enabled agents only unless include_disabled is true. ' +
        'Returns one line per agent: name, id, model.',
      inputSchema: {
        include_disabled: z.boolean().default(false).describe('Also list disabled agents.'),
      },
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args, extra) =>
      guard({}, async () => {
        const agents = await deps.api.listAgents(extra.signal);
        return textResult(formatAgents(agents, { includeDisabled: args.include_disabled }));
      }),
  );
}
