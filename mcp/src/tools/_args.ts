import { z } from 'zod';

/**
 * Shared input-schema fragments. Flat scalars only. `repo`, `pr`, `run_id`
 * and `agent` stay loose here and are validated in the handler
 * (domain/args.ts), so a bad value gets a catalog message with a next step
 * instead of the SDK's generic "-32602 Input validation error".
 */

export const repo = z.string().describe('GitHub repository as "owner/name", e.g. the repo of the PR.');

export const pr = z.number().describe('Pull request number in that repository.');

export const severityMin = z
  .enum(['CRITICAL', 'WARNING', 'SUGGESTION'])
  .default('SUGGESTION')
  .describe('Lowest severity to include. CRITICAL shows only blockers.');

/** No schema default: the handler applies DEFAULT_LIMIT[response_format] (20 concise, 10 detailed). */
export const limit = z
  .number()
  .int()
  .min(1)
  .max(50)
  .optional()
  .describe('Max findings to list, default 20 (10 when detailed); counts always show totals.');

export const conventionsLimit = z
  .number()
  .int()
  .min(1)
  .max(50)
  .optional()
  .describe('Max conventions to list, default 20 (10 when detailed).');

export const responseFormat = z
  .enum(['concise', 'detailed'])
  .default('concise')
  .describe('concise: one line per finding. detailed: adds rationale and suggested fix (more tokens).');
