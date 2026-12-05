import type { ConventionCandidate } from '@devdigest/shared';
import { messages } from '../domain/errors.js';
import { MAX_CHARS, OMITTED_LINE_RESERVE, applyBudget, linesCost } from './budget.js';
import type { ResponseFormat } from './findings.js';
import { safeText, wrapUntrusted, wrapperOverhead } from './untrusted.js';

/**
 * get_conventions rendering. Rules and snippets come from repository content
 * (attacker-controllable), so they are sanitized and wrapped as untrusted.
 * Rejected candidates are never shown; snippets only in `detailed`.
 */

export const CONVENTIONS_LABEL = 'devdigest-conventions';

const LIMITS = { category: 40, rule: 200, path: 160, snippet: 300 } as const;

export interface ConventionView {
  category: string;
  rule: string;
  /** `path:start-end` (or just `path` when the range is unknown). */
  evidence: string;
  status: 'accepted' | 'pending';
  snippet?: string;
}

export interface ConventionsView {
  repo: string;
  counts: { accepted: number; pending: number };
  conventions: ConventionView[];
  omitted: number;
}

export interface ConventionsOptions {
  repo: string;
  includePending: boolean;
  limit: number;
  format: ResponseFormat;
}

function evidence(c: ConventionCandidate): string {
  const path = safeText(c.evidence_path, LIMITS.path, { oneLine: true }) || '(no file)';
  if (c.evidence_start_line == null) return path;
  const end = c.evidence_end_line ?? c.evidence_start_line;
  return end > c.evidence_start_line ? `${path}:${c.evidence_start_line}-${end}` : `${path}:${c.evidence_start_line}`;
}

export function toConventionsView(candidates: readonly ConventionCandidate[], opts: ConventionsOptions): ConventionsView {
  const counts = { accepted: 0, pending: 0 };
  for (const c of candidates) {
    if (c.status === 'accepted') counts.accepted += 1;
    else if (c.status === 'pending') counts.pending += 1;
  }
  const visible = candidates
    .filter((c) => c.status === 'accepted' || (opts.includePending && c.status === 'pending'))
    .sort((a, b) => b.confidence - a.confidence);
  const limit = Math.max(1, Math.floor(opts.limit));
  const shown = visible.slice(0, limit);

  return {
    repo: safeText(opts.repo, 140, { oneLine: true }),
    counts,
    conventions: shown.map((c) => {
      const view: ConventionView = {
        category: safeText(c.category, LIMITS.category, { oneLine: true }) || 'general',
        rule: safeText(c.rule, LIMITS.rule, { oneLine: true }),
        evidence: evidence(c),
        status: c.status === 'accepted' ? 'accepted' : 'pending',
      };
      if (opts.format === 'detailed') {
        const snippet = safeText(c.evidence_snippet, LIMITS.snippet);
        if (snippet) view.snippet = snippet;
      }
      return view;
    }),
    omitted: visible.length - shown.length,
  };
}

function renderConvention(c: ConventionView): string {
  const pending = c.status === 'pending' ? ' (pending)' : '';
  const head = `- [${c.category}] ${c.rule}${pending} — ${c.evidence}`;
  if (!c.snippet) return head;
  const snippet = c.snippet
    .split('\n')
    .map((line) => `    ${line.trimEnd()}`)
    .join('\n');
  return `${head}\n${snippet}`;
}

export function renderConventions(view: ConventionsView): string {
  const head = [
    `## Conventions of ${view.repo} — ${view.counts.accepted} accepted · ${view.counts.pending} pending`,
  ];
  const next = 'Follow these rules when writing or reviewing code in this repository.';
  const fixed =
    linesCost(head) + 40 + wrapperOverhead(CONVENTIONS_LABEL) + next.length + OMITTED_LINE_RESERVE;
  const { kept, dropped } = applyBudget(view.conventions.map(renderConvention), MAX_CHARS - fixed);
  const omitted = view.omitted + dropped;
  head.push(`Showing ${kept.length} of ${kept.length + omitted}, highest confidence first.`);

  const tail: string[] = [];
  if (dropped > 0) tail.push(`${omitted} more omitted — lower limit or use response_format="concise".`);
  else if (omitted > 0) tail.push(`${omitted} more omitted by limit — raise limit to see them.`);
  tail.push(next);
  return [...head, wrapUntrusted(CONVENTIONS_LABEL, kept.join('\n')), ...tail].join('\n');
}

/**
 * Text for get_conventions. Nothing to show → the catalog's non-error
 * "no accepted conventions" message (or a pending-specific variant).
 */
export function formatConventions(candidates: readonly ConventionCandidate[], opts: ConventionsOptions): string {
  const view = toConventionsView(candidates, opts);
  if (view.conventions.length === 0) {
    return opts.includePending
      ? `No accepted or pending conventions for ${view.repo}. Extract them in DevDigest → Repo → Conventions.`
      : messages.noAcceptedConventions(opts.repo);
  }
  return renderConventions(view);
}
