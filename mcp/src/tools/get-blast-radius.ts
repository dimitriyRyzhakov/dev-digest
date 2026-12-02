import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { textResult } from '../domain/errors.js';
import { pr, repo } from './_args.js';

export const GET_BLAST_RADIUS = 'get_blast_radius';

export const BLAST_RADIUS_UNAVAILABLE =
  "Blast radius is not available yet (planned for M4). Use get_findings for this PR's review or get_conventions for repo rules.";

/**
 * Flagged stub (DEVDIGEST_MCP_BLAST_RADIUS=1): registered with the arguments
 * the real tool will take, always answers isError. Future output shape:
 * `BlastRadius` in server/src/vendor/shared/contracts/brief.ts.
 */
export function registerGetBlastRadius(server: McpServer): void {
  server.registerTool(
    GET_BLAST_RADIUS,
    {
      title: 'Get pull request blast radius (not available yet)',
      description:
        'Planned: the impact map of a pull request, i.e. callers and dependents of the changed code. ' +
        'Not available yet in this DevDigest build. ' +
        'Always returns an error that points to the tools to use instead. ' +
        'Returns no data.',
      inputSchema: { repo, pr },
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async () => textResult(BLAST_RADIUS_UNAVAILABLE, true),
  );
}
