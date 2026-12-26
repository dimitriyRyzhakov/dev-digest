import type { AgentColumn, Conflict, ConflictTake, FindingRecord, Severity } from '@devdigest/shared';

/** Pure rules of the multi-agent review (M7): which findings are about the same place. */

/** Titles are untrusted model text: only this many characters are ever compared. */
const TITLE_CHARS = 300;
const MIN_WORD_CHARS = 3;
/** Share of the shorter title's words that both titles must have. */
const SIMILAR_TITLE = 0.4;

const SEVERITY_RANK: Record<Severity, number> = { CRITICAL: 0, WARNING: 1, SUGGESTION: 2 };

type MatchInput = Pick<FindingRecord, 'file' | 'start_line' | 'end_line' | 'category' | 'title'>;

function titleWords(title: string): Set<string> {
  const words = title.slice(0, TITLE_CHARS).toLowerCase().split(/[^\p{L}\p{N}]+/u);
  return new Set(words.filter((w) => w.length >= MIN_WORD_CHARS));
}

function similarTitles(a: string, b: string): boolean {
  const wordsA = titleWords(a);
  const wordsB = titleWords(b);
  const smaller = Math.min(wordsA.size, wordsB.size);
  if (smaller === 0) return false;
  const shared = [...wordsA].filter((w) => wordsB.has(w)).length;
  return shared / smaller >= SIMILAR_TITLE;
}

/** Same file, at least one shared line, and the same category or a similar title. */
export function findingsMatch(a: MatchInput, b: MatchInput): boolean {
  return (
    a.file === b.file &&
    a.start_line <= b.end_line &&
    b.start_line <= a.end_line &&
    (a.category === b.category || similarTitles(a.title, b.title))
  );
}

/** Highest severity first, then the lowest line. */
function bySeverityThenLine(a: FindingRecord, b: FindingRecord): number {
  return SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.start_line - b.start_line;
}

function takeOf(column: AgentColumn, group: ReadonlySet<FindingRecord>): ConflictTake {
  const [top] = column.findings.filter((f) => group.has(f)).sort(bySeverityThenLine);
  return {
    run_id: column.run_id,
    agent_id: column.agent_id,
    persona: column.agent_name,
    verdict: top?.severity ?? (column.status === 'done' ? 'ignored' : column.status),
    note: top?.title ?? null,
  };
}

/**
 * Groups every finding of a multi-run by place in the code, with one take per
 * column. Matches chain (A–B and B–C give one group), so each finding is in
 * exactly one group.
 */
export function buildLocationGroups(columns: AgentColumn[]): Conflict[] {
  let rest = columns.flatMap((c) => c.findings);
  const groups: Conflict[] = [];
  while (rest.length > 0) {
    // A Set visits items added while iterating, so this follows the whole chain.
    const group = new Set([rest[0]!]);
    for (const member of group) {
      for (const f of rest) if (findingsMatch(member, f)) group.add(f);
    }
    rest = rest.filter((f) => !group.has(f));
    const lead = [...group].sort(bySeverityThenLine)[0]!;
    groups.push({
      file: lead.file,
      line: lead.start_line,
      title: lead.title,
      takes: columns.map((c) => takeOf(c, group)),
    });
  }
  return groups.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
}
