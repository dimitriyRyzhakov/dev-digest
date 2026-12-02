import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { parseRepo } from '../domain/args.js';
import { type ErrorContext, ToolError, messages, textResult } from '../domain/errors.js';
import { formatConventions } from '../format/conventions.js';
import { DEFAULT_LIMIT } from '../format/findings.js';
import { conventionsLimit, repo, responseFormat } from './_args.js';
import { type ToolDeps, guard } from './_tool.js';

export const GET_CONVENTIONS = 'get_conventions';

export function registerGetConventions(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    GET_CONVENTIONS,
    {
      title: 'Get repository conventions from DevDigest',
      description:
        'Returns the house coding conventions DevDigest extracted for a repository, each with the file that evidences it. ' +
        'Use it before writing or reviewing code in that repo to follow its style and patterns. ' +
        'Shows accepted conventions only unless include_pending is true; it never runs a new extraction. ' +
        'Returns one line per rule: category, rule, evidence path:lines.',
      inputSchema: {
        repo,
        include_pending: z.boolean().default(false).describe('Also list conventions not yet accepted.'),
        limit: conventionsLimit,
        response_format: responseFormat,
      },
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args, extra) => {
      const ctx: ErrorContext = {};
      return guard(ctx, async () => {
        const target = parseRepo(args.repo);
        ctx.repo = target.fullName;
        const { api } = deps;

        // GitHub names are case-insensitive; the API stores them as added.
        const wanted = target.fullName.toLowerCase();
        const repos = await api.listRepos(extra.signal);
        const found = repos.find((r) => r.full_name.toLowerCase() === wanted);
        if (!found) throw new ToolError(messages.repoNotFound(target.fullName));

        const list = await api.listConventions(found.id, extra.signal);
        return textResult(
          formatConventions(list.candidates, {
            repo: found.full_name,
            includePending: args.include_pending,
            limit: args.limit ?? DEFAULT_LIMIT[args.response_format],
            format: args.response_format,
          }),
        );
      });
    },
  );
}
