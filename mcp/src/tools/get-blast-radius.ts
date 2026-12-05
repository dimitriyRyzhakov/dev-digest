import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { PrRef } from '@devdigest/shared';
import { parsePr, parseRepo } from '../domain/args.js';
import { ApiError, type ErrorContext, ToolError, messages, textResult } from '../domain/errors.js';
import { formatBlast } from '../format/blast.js';
import { pr, repo } from './_args.js';
import { type ToolDeps, guard } from './_tool.js';

export const GET_BLAST_RADIUS = 'get_blast_radius';

/** API codes meaning "this PR is not in DevDigest" (resolve → pr_not_imported, blast → not_found). */
const PR_MISSING_CODES = new Set(['pr_not_imported', 'not_found']);

function isPrMissing(err: unknown): boolean {
  return err instanceof ApiError && PR_MISSING_CODES.has(err.code);
}

/**
 * Read-only impact map of a PR: changed symbols → callers `file:line` →
 * endpoints / crons. The API computes it from the repo index (the same map
 * the UI BlastCard shows); this tool never syncs, imports or computes.
 */
export function registerGetBlastRadius(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    GET_BLAST_RADIUS,
    {
      title: 'Get pull request blast radius from DevDigest',
      description:
        'Returns the impact map of a pull request from the DevDigest repo index: changed symbols, the code that calls them, and the endpoints and crons they reach. ' +
        'Use it before reviewing or merging a PR to see what else in the repo the change can break. ' +
        'Reads the existing index only; it never imports the PR or runs a review. ' +
        'Returns one block per changed symbol with callers as file:line, plus a note when the index was incomplete.',
      inputSchema: { repo, pr },
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args, extra) => {
      const ctx: ErrorContext = {};
      return guard(ctx, async () => {
        const target = parseRepo(args.repo);
        ctx.repo = target.fullName;
        const prNumber = parsePr(args.pr);
        ctx.pr = prNumber;
        const { api } = deps;

        try {
          const ref: PrRef = await api.resolvePr(target.fullName, prNumber, extra.signal);
          const blast = await api.getBlast(ref.pr_id, extra.signal);
          return textResult(formatBlast(blast, { repo: target.fullName, pr: prNumber }));
        } catch (err) {
          if (isPrMissing(err)) throw new ToolError(messages.prNotFound(target.fullName, prNumber));
          throw err;
        }
      });
    },
  );
}
