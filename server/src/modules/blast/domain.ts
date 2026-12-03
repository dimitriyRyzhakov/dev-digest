import type { BlastDegradedReason, BlastRadius, DownstreamImpact } from '@devdigest/shared';
import { HISTORY_LIMITS } from './constants.js';

/**
 * Blast radius domain (M4): pure mapping from the repo-intel index result to the
 * `BlastRadius` contract, plus the pure parts of prior-PR history. Own input
 * types — `domain-pure` forbids importing `repo-intel/types.ts`; the facade's
 * `BlastResult` is structurally assignable to `BlastIndexInput`.
 */

export interface BlastChangedSymbolInput {
  file: string;
  name: string;
  kind: string;
}

export interface BlastCallerInput {
  /** File of the caller. */
  file: string;
  /** Enclosing symbol of the call site. */
  symbol: string;
  /** Changed symbol this caller reaches. */
  viaSymbol: string;
  /** Declaring file of `viaSymbol`. */
  viaFile: string;
  line: number;
  rank: number;
}

export interface BlastIndexInput {
  changedSymbols: BlastChangedSymbolInput[];
  callers: BlastCallerInput[];
  /** Per caller file facts; absent on the ripgrep (degraded) path. */
  factsByFile?: Record<string, { endpoints: string[]; crons: string[] }>;
  degraded?: boolean;
  reason?: BlastDegradedReason;
}

/** A PR with its repo and changed paths — what blast + history need. */
export interface BlastPullInput {
  repoId: string;
  owner: string;
  name: string;
  number: number;
  base: string;
  paths: string[];
}

/** A base-branch commit that touched some of the PR's files. */
export interface PathCommitInput {
  sha: string;
  /** Subject line (untrusted author text). */
  message: string;
  date: string;
  files: string[];
}

/** A prior PR picked from the commit log, before GitHub metadata. */
export interface PriorPrRef {
  number: number;
  /** Date of the newest commit mentioning the PR (fallback for `merged_at`). */
  date: string;
  /** Changed files of the current PR that this prior PR's commits touched. */
  filesOverlap: string[];
}

const byCaller = (a: BlastCallerInput, b: BlastCallerInput): number =>
  b.rank - a.rank || cmp(a.file, b.file) || a.line - b.line;

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Index result → `BlastRadius`. One `DownstreamImpact` per changed symbol with
 * callers, grouped by `(viaFile, viaSymbol)`; endpoints / crons are the sorted
 * union of the callers' file facts. Groups by max caller rank desc, then name;
 * callers by rank desc, then file, then line. A caller in the symbol's own
 * declaring file (`file === viaFile`) is dropped — the facade already filters
 * these; this is defence in depth.
 */
export function toBlastRadius(input: BlastIndexInput): BlastRadius {
  const groups = new Map<string, BlastCallerInput[]>();
  for (const c of input.callers) {
    if (c.file === c.viaFile) continue;
    const key = JSON.stringify([c.viaFile, c.viaSymbol]);
    const arr = groups.get(key);
    if (arr) arr.push(c);
    else groups.set(key, [c]);
  }

  const ranked: Array<{ impact: DownstreamImpact; maxRank: number; viaFile: string }> = [];
  for (const callers of groups.values()) {
    const sorted = [...callers].sort(byCaller);
    const first = sorted[0]!;
    const endpoints = new Set<string>();
    const crons = new Set<string>();
    for (const c of sorted) {
      const facts = input.factsByFile?.[c.file];
      if (!facts) continue;
      for (const e of facts.endpoints) endpoints.add(e);
      for (const k of facts.crons) crons.add(k);
    }
    ranked.push({
      maxRank: first.rank,
      viaFile: first.viaFile,
      impact: {
        symbol: first.viaSymbol,
        callers: sorted.map((c) => ({ name: c.symbol, file: c.file, line: c.line })),
        endpoints_affected: [...endpoints].sort(cmp),
        crons_affected: [...crons].sort(cmp),
      },
    });
  }
  ranked.sort(
    (a, b) =>
      b.maxRank - a.maxRank || cmp(a.impact.symbol, b.impact.symbol) || cmp(a.viaFile, b.viaFile),
  );
  const downstream = ranked.map((r) => r.impact);

  const changed_symbols = input.changedSymbols.map((s) => ({
    name: s.name,
    file: s.file,
    kind: s.kind,
  }));

  return {
    changed_symbols,
    downstream,
    summary: blastSummary(changed_symbols.length, downstream, input.degraded ? input.reason : undefined),
    ...(input.degraded !== undefined ? { degraded: input.degraded } : {}),
    ...(input.reason !== undefined ? { reason: input.reason } : {}),
  };
}

/**
 * Code-built one-line summary:
 * `"N changed symbols, M callers, E endpoints, C cron affected."` or
 * `"N changed symbols, no downstream callers found."`, plus
 * `" (index: <reason>)"` when degraded.
 */
export function blastSummary(
  symbolCount: number,
  downstream: DownstreamImpact[],
  degradedReason?: BlastDegradedReason,
): string {
  const callers = downstream.reduce((n, d) => n + d.callers.length, 0);
  const endpoints = new Set(downstream.flatMap((d) => d.endpoints_affected)).size;
  const crons = new Set(downstream.flatMap((d) => d.crons_affected)).size;
  const base =
    callers === 0
      ? `${symbolCount} changed symbols, no downstream callers found.`
      : `${symbolCount} changed symbols, ${callers} callers, ${endpoints} endpoints, ${crons} cron affected.`;
  return degradedReason ? `${base} (index: ${degradedReason})` : base;
}

// Bounded and anchored on literal text, run on a clipped subject only.
const SQUASH_REF_RE = /\(#(\d{1,9})\)/g;
const MERGE_REF_RE = /Merge pull request #(\d{1,9})\b/g;

/**
 * PR numbers referenced by a commit subject: `(#123)` (squash merge) or
 * `Merge pull request #123`. The untrusted subject is clipped first.
 */
export function parsePrNumbers(subject: string): number[] {
  const text = subject.slice(0, HISTORY_LIMITS.subjectParseChars);
  const out: number[] = [];
  for (const re of [MERGE_REF_RE, SQUASH_REF_RE]) {
    for (const m of text.matchAll(re)) {
      const n = Number(m[1]);
      if (Number.isSafeInteger(n) && n > 0 && !out.includes(n)) out.push(n);
    }
  }
  return out;
}

/**
 * First sentence of an untrusted PR body, whitespace-collapsed, ≤
 * `HISTORY_LIMITS.notesChars`. The body is clipped before any scanning; no
 * backtracking regex is used.
 */
export function firstSentence(body: string | null | undefined): string {
  if (!body) return '';
  const text = body.slice(0, HISTORY_LIMITS.bodyParseChars).replace(/\s+/g, ' ').trim();
  let end = text.length;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if ((ch === '.' || ch === '!' || ch === '?') && (i + 1 === text.length || text[i + 1] === ' ')) {
      end = i + 1;
      break;
    }
  }
  return text.slice(0, Math.min(end, HISTORY_LIMITS.notesChars)).trim();
}

/**
 * Prior PRs from base-branch commits (newest first): PR numbers parsed from the
 * subjects, the current PR excluded, the newest `max` distinct numbers kept.
 * `filesOverlap` = changed paths touched by any commit of that PR.
 */
export function selectPriorPrs(
  commits: PathCommitInput[],
  currentNumber: number,
  changedPaths: string[],
  max: number = HISTORY_LIMITS.maxPrs,
): PriorPrRef[] {
  const changed = new Set(changedPaths);
  const byNumber = new Map<number, { date: string; files: Set<string> }>();
  for (const c of commits) {
    for (const n of parsePrNumbers(c.message)) {
      if (n === currentNumber) continue;
      let entry = byNumber.get(n);
      if (!entry) {
        if (byNumber.size >= max) continue;
        entry = { date: c.date, files: new Set() };
        byNumber.set(n, entry);
      }
      for (const f of c.files) if (changed.has(f)) entry.files.add(f);
    }
  }
  return [...byNumber.entries()].map(([number, e]) => ({
    number,
    date: e.date,
    filesOverlap: [...e.files].sort(cmp),
  }));
}
