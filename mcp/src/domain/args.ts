import type { Severity } from '@devdigest/shared';
import { ToolError, messages } from './errors.js';

/**
 * Tool argument validation. Input schemas stay loose (flat scalars) so a bad
 * value reaches the handler and gets an error with a next step instead of a
 * bare JSON-RPC -32602. Every parser throws `ToolError` on bad input.
 */

/** Same grammar as server `GITHUB_OWNER_RE` / `GITHUB_REPO_RE` (server/src/modules/repos/constants.ts). */
const OWNER_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;
const NAME_RE = /^[A-Za-z0-9._-]{1,100}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Longest valid "owner/name": 39 + 1 + 100. Checked before any regex. */
const MAX_REPO_CHARS = 140;
const MAX_PR_NUMBER = 2_147_483_647;

export interface RepoRef {
  owner: string;
  name: string;
  /** Canonical "owner/name" as typed (GitHub names are case-insensitive; the API matches). */
  fullName: string;
}

export function parseRepo(input: unknown): RepoRef {
  if (typeof input !== 'string') throw new ToolError(messages.badRepo(input));
  const value = input.trim();
  if (value.length === 0 || value.length > MAX_REPO_CHARS) throw new ToolError(messages.badRepo(input));
  const slash = value.indexOf('/');
  if (slash < 0 || value.indexOf('/', slash + 1) >= 0) throw new ToolError(messages.badRepo(input));
  const owner = value.slice(0, slash);
  const name = value.slice(slash + 1);
  if (!OWNER_RE.test(owner) || !NAME_RE.test(name) || name === '.' || name === '..') {
    throw new ToolError(messages.badRepo(input));
  }
  return { owner, name, fullName: `${owner}/${name}` };
}

export function parsePr(input: unknown): number {
  const value = typeof input === 'string' && /^\d{1,10}$/.test(input.trim()) ? Number(input.trim()) : input;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > MAX_PR_NUMBER) {
    throw new ToolError(messages.badPr());
  }
  return value;
}

export function parseRunId(input: unknown): string {
  if (typeof input !== 'string') throw new ToolError(messages.badRunId());
  const value = input.trim();
  if (value.length !== 36 || !UUID_RE.test(value)) throw new ToolError(messages.badRunId());
  return value.toLowerCase();
}

/** CRITICAL first. */
export const SEVERITY_ORDER: readonly Severity[] = ['CRITICAL', 'WARNING', 'SUGGESTION'];

export function severityRank(severity: Severity): number {
  return SEVERITY_ORDER.indexOf(severity);
}

/** True when `severity` is at least as severe as `min` (CRITICAL ≥ WARNING ≥ SUGGESTION). */
export function meetsSeverity(severity: Severity, min: Severity): boolean {
  return severityRank(severity) <= severityRank(min);
}
