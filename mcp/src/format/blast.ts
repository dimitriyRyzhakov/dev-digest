import type { BlastDegradedReason, BlastRadius, DownstreamImpact } from '@devdigest/shared';
import { MAX_CHARS, OMITTED_LINE_RESERVE, applyBudget, linesCost } from './budget.js';
import { safeText, wrapUntrusted, wrapperOverhead } from './untrusted.js';

/**
 * get_blast_radius rendering. The map itself is computed by the API
 * (`GET /pulls/:id/blast`); this only lays it out. Symbol names, file paths,
 * caller names, endpoints and crons come from repository content
 * (attacker-controllable), so every one goes through `safeText` and the map
 * is wrapped as untrusted. Order is the server's (highest-rank symbols first).
 */

export const BLAST_LABEL = 'devdigest-blast';

const LIMITS = { name: 120, path: 200, fact: 160, summary: 300 } as const;
/** Changed symbols without callers listed by name before "+N more". */
const MAX_UNREACHED = 20;

/** Plain-language degraded note per reason; the next step is shared. */
export const DEGRADED_NOTES: Record<BlastDegradedReason, string> = {
  flag_off: 'the repo index is turned off, so callers come from a text search and may be incomplete',
  index_failed: 'the last repo index run failed, so callers come from a text search and may be incomplete',
  index_partial: 'the repo index is partial, so some callers may be missing',
  repo_too_large: 'the repository is too large to index fully, so callers may be incomplete',
  no_data: 'there is no repo index data for this repository yet',
};

const RESYNC_HINT = 'Resync the repo index in DevDigest (Repo → Resync), then call get_blast_radius again.';

export interface BlastOptions {
  repo: string;
  pr: number;
}

const line = (text: string) => safeText(text, LIMITS.name, { oneLine: true });
const path = (text: string) => safeText(text, LIMITS.path, { oneLine: true });
const fact = (text: string) => safeText(text, LIMITS.fact, { oneLine: true });

/** One symbol: name, then callers `file:line (caller)`, endpoints and crons. */
function renderImpact(impact: DownstreamImpact): string {
  const out = [`- ${line(impact.symbol) || '(unnamed)'} — ${impact.callers.length} caller${impact.callers.length === 1 ? '' : 's'}`];
  for (const c of impact.callers) {
    const name = line(c.name);
    out.push(`  - ${path(c.file)}:${c.line}${name ? ` (${name})` : ''}`);
  }
  if (impact.endpoints_affected.length > 0) {
    out.push(`  - endpoints: ${impact.endpoints_affected.map(fact).join(', ')}`);
  }
  if (impact.crons_affected.length > 0) {
    out.push(`  - crons: ${impact.crons_affected.map(fact).join(', ')}`);
  }
  return out.join('\n');
}

function uniqueCount(lists: readonly (readonly string[])[]): number {
  return new Set(lists.flat()).size;
}

/** Changed symbols that no downstream entry names (no callers found). */
function unreachedLine(blast: BlastRadius): string | undefined {
  const reached = new Set(blast.downstream.map((d) => d.symbol));
  const names = blast.changed_symbols.filter((s) => !reached.has(s.name)).map((s) => line(s.name));
  const unique = [...new Set(names.filter((n) => n.length > 0))];
  if (unique.length === 0) return undefined;
  const shown = unique.slice(0, MAX_UNREACHED);
  const more = unique.length - shown.length;
  return `No callers found for: ${shown.join(', ')}${more > 0 ? ` (+${more} more)` : ''}`;
}

/**
 * Text for get_blast_radius: header with counts, server summary, degraded
 * note (when the index was not complete), then the untrusted map. Pure; ≤ MAX_CHARS.
 */
export function formatBlast(blast: BlastRadius, opts: BlastOptions): string {
  const repo = safeText(opts.repo, 140, { oneLine: true });
  const callers = blast.downstream.reduce((sum, d) => sum + d.callers.length, 0);
  const endpoints = uniqueCount(blast.downstream.map((d) => d.endpoints_affected));
  const crons = uniqueCount(blast.downstream.map((d) => d.crons_affected));

  const head = [
    `## Blast radius of ${repo}#${opts.pr} — ${blast.changed_symbols.length} changed symbols · ${callers} callers · ${endpoints} endpoints · ${crons} crons`,
  ];
  const summary = safeText(blast.summary, LIMITS.summary, { oneLine: true });
  if (summary) head.push(`Summary: ${summary}`);
  if (blast.degraded) {
    const note = blast.reason ? DEGRADED_NOTES[blast.reason] : 'the repo index was not complete';
    head.push(`Degraded${blast.reason ? ` (${blast.reason})` : ''}: ${note}. ${RESYNC_HINT}`);
  }

  if (blast.changed_symbols.length === 0 && blast.downstream.length === 0) {
    head.push('No changed symbols were found in the repo index for this PR, so there is no impact map.');
    return head.join('\n');
  }

  const unreached = unreachedLine(blast);
  const next = 'Check these callers, endpoints and crons before merging; they can break when the changed code does.';
  const fixed =
    linesCost(head) +
    wrapperOverhead(BLAST_LABEL) +
    (unreached ? unreached.length + 1 : 0) +
    next.length +
    OMITTED_LINE_RESERVE;
  const { kept, dropped } = applyBudget(blast.downstream.map(renderImpact), MAX_CHARS - fixed);

  const body = [...kept];
  if (kept.length === 0 && dropped === 0) body.push('No downstream callers found for the changed symbols.');
  if (unreached) body.push(unreached);

  const tail: string[] = [];
  if (dropped > 0) tail.push(`${dropped} more changed symbols with callers omitted to fit the response size.`);
  if (blast.downstream.length > 0) tail.push(next);
  return [...head, wrapUntrusted(BLAST_LABEL, body.join('\n')), ...tail].join('\n');
}
