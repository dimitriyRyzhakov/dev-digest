import { z } from 'zod';
import {
  RiskSeverity,
  type BlastRadius,
  type BriefMissingInput,
  type BriefRisk,
  type ChatMessage,
  type PrIntentRecord,
  type ReviewFocusItem,
  type SmartDiff,
  type SmartDiffRole,
} from '@devdigest/shared';
import { BRIEF_LIMITS } from './constants.js';

/**
 * M5 PR Brief — pure rules: brief facts from the collected inputs, token
 * budget (whole categories cut in the spec's order), prompt layout (every
 * PR / issue / doc / intent / blast string inside the untrusted wrapper, never
 * a hunk body), and grounding + clipping of the model's answer against the PR
 * files, their changed hunks and the blast map. No I/O.
 */

const L = BRIEF_LIMITS;

/** Untrusted-delimiter wrapper (platform/prompt.ts#wrapUntrusted, injected). */
export type WrapUntrusted = (label: string, content: string) => string;

// ================================================================== text

// eslint-disable-next-line no-control-regex
const CONTROL_RUN_RE = /[\x00-\x1f\x7f]+/g;
// eslint-disable-next-line no-control-regex
const CONTROL_NO_NL_RE = /[\x00-\x09\x0b-\x1f\x7f]+/g;

/** Cut to `max` chars; a cut text ends with `…` and stays ≤ max. */
function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, Math.max(0, max - 1))}…` : text;
}

/** One line: control chars → space, trimmed, ≤ max (clip first: untrusted text, no regex on 65k). */
function oneLine(text: string, max: number): string {
  return clip(text.slice(0, max * 2).replace(CONTROL_RUN_RE, ' ').trim(), max);
}

/** Plain multi-line text: control chars except `\n` → space, trimmed, ≤ max. */
function plainText(text: string, max: number): string {
  return clip(text.slice(0, max * 2).replace(CONTROL_NO_NL_RE, ' ').trim(), max);
}

function normalizePath(path: string): string {
  const p = path.trim();
  return p.startsWith('./') ? p.slice(2) : p;
}

// ================================================================= facts

export interface BriefIntentFact {
  text: string;
  category: string;
  inScope: string[];
  outOfScope: string[];
  riskAreas: string[];
  /** Computed for another head SHA than the PR's current one (AC-21). */
  stale: boolean;
}

export interface BriefBlastFact {
  summary: string;
  degraded: boolean;
  reason: string | null;
  symbols: { name: string; file: string; kind: string }[];
  callers: { symbol: string; name: string; file: string; line: number }[];
}

export interface BriefFileFact {
  path: string;
  additions: number;
  deletions: number;
  role: SmartDiffRole | null;
}

/** The prepared, size-limited input of the model call (spec "Inputs and provenance"). */
export interface BriefFacts {
  repo: string;
  prNumber: number;
  title: string;
  /** Null when empty or cut by the budget. */
  description: string | null;
  intent: BriefIntentFact | null;
  blast: BriefBlastFact | null;
  files: BriefFileFact[];
  /** False once per-file stats (counts + roles) were cut; paths stay. */
  stats: boolean;
  issues: { number: number; title: string; body: string }[];
  specs: { path: string; text: string }[];
}

export interface BriefFactsInput {
  repo: string;
  pull: { number: number; title: string; body: string | null; headSha: string };
  files: { path: string; additions: number; deletions: number }[];
  intent: PrIntentRecord | null;
  /** Null when blast radius could not be computed (threw). */
  blast: BlastRadius | null;
  smartDiff: SmartDiff | null;
  issues: { number: number; title: string; body: string }[];
  specs: { path: string; text: string }[];
}

/** Intent is stale when it was not computed for the PR's current head (unknown head counts as stale). */
export function isIntentStale(intent: { head_sha?: string | null }, headSha: string): boolean {
  return intent.head_sha !== headSha;
}

/**
 * Collected inputs → brief facts + the missing inputs known before the budget
 * (AC-20, AC-21, AC-27). Every string is clipped here, before rendering.
 */
export function buildBriefFacts(input: BriefFactsInput): { facts: BriefFacts; missing: BriefMissingInput[] } {
  const missing: BriefMissingInput[] = [];
  const { intent, blast, smartDiff } = input;

  let intentFact: BriefIntentFact | null = null;
  if (!intent) missing.push('no_intent');
  else {
    const stale = isIntentStale(intent, input.pull.headSha);
    if (stale) missing.push('intent_stale');
    const items = (xs: string[]) => xs.slice(0, L.scopeItems).map((s) => oneLine(s, L.scopeItemChars));
    intentFact = {
      text: plainText(intent.intent, L.intentChars),
      category: intent.category,
      inScope: items(intent.in_scope),
      outOfScope: items(intent.out_of_scope),
      riskAreas: intent.risk_areas.slice(0, L.riskAreaLabels).map((r) => oneLine(r.label, L.scopeItemChars)),
      stale,
    };
  }

  let blastFact: BriefBlastFact | null = null;
  if (!blast) missing.push('blast_unavailable');
  else {
    if (blast.degraded) missing.push('blast_degraded');
    blastFact = {
      summary: plainText(blast.summary, L.blastSummaryChars),
      degraded: blast.degraded ?? false,
      reason: blast.reason ?? null,
      symbols: blast.changed_symbols.slice(0, L.symbols).map((s) => ({
        name: oneLine(s.name, L.nameChars),
        file: oneLine(s.file, L.pathChars),
        kind: oneLine(s.kind, 40),
      })),
      callers: blast.downstream
        .flatMap((d) => d.callers.map((c) => ({ symbol: d.symbol, ...c })))
        .slice(0, L.callers)
        .map((c) => ({
          symbol: oneLine(c.symbol, L.nameChars),
          name: oneLine(c.name, L.nameChars),
          file: oneLine(c.file, L.pathChars),
          line: c.line,
        })),
    };
  }

  if (input.files.length === 0) missing.push('no_changed_files');
  const roles = new Map<string, SmartDiffRole>();
  for (const g of smartDiff?.groups ?? []) for (const f of g.files) roles.set(f.path, g.role);
  const files = [...input.files]
    .sort((a, b) => b.additions + b.deletions - (a.additions + a.deletions))
    .slice(0, L.files)
    .map((f) => ({
      path: oneLine(f.path, L.pathChars),
      additions: f.additions,
      deletions: f.deletions,
      role: roles.get(f.path) ?? null,
    }));

  const description = plainText(input.pull.body ?? '', L.descriptionChars);
  return {
    facts: {
      repo: input.repo,
      prNumber: input.pull.number,
      title: oneLine(input.pull.title, L.prTitleChars),
      description: description === '' ? null : description,
      intent: intentFact,
      blast: blastFact,
      files,
      stats: true,
      issues: input.issues.slice(0, L.issues).map((i) => ({
        number: i.number,
        title: oneLine(i.title, L.issueTitleChars),
        body: plainText(i.body, L.issueBodyChars),
      })),
      specs: input.specs.slice(0, L.specs).map((s) => ({
        path: oneLine(s.path, L.pathChars),
        text: plainText(s.text, L.specChars),
      })),
    },
    missing,
  };
}

// ================================================================ budget

/** AC-30 / D4 — whole categories, cut in this order until the facts fit. */
const CUTS: ReadonlyArray<{
  id: BriefMissingInput;
  has: (f: BriefFacts) => boolean;
  cut: (f: BriefFacts) => BriefFacts;
}> = [
  { id: 'specs_cut', has: (f) => f.specs.length > 0, cut: (f) => ({ ...f, specs: [] }) },
  { id: 'issue_cut', has: (f) => f.issues.length > 0, cut: (f) => ({ ...f, issues: [] }) },
  { id: 'description_cut', has: (f) => f.description !== null, cut: (f) => ({ ...f, description: null }) },
  {
    id: 'callers_cut',
    has: (f) => (f.blast?.callers.length ?? 0) > 0,
    cut: (f) => ({ ...f, blast: f.blast ? { ...f.blast, callers: [] } : null }),
  },
  { id: 'stats_cut', has: (f) => f.stats && f.files.length > 0, cut: (f) => ({ ...f, stats: false }) },
];

/**
 * Drop whole input categories (specs → issue → description → callers → stats)
 * until `count(render(facts)) ≤ budget`; each cut category is listed once.
 * When everything is cut and it still does not fit, the rest is sent as is.
 */
export function fitBriefBudget(
  facts: BriefFacts,
  count: (text: string) => number,
  render: (facts: BriefFacts) => string,
  budget: number = L.inputTokens,
): { facts: BriefFacts; cut: BriefMissingInput[] } {
  let current = facts;
  const cut: BriefMissingInput[] = [];
  for (const step of CUTS) {
    if (count(render(current)) <= budget) break;
    if (!step.has(current)) continue;
    current = step.cut(current);
    cut.push(step.id);
  }
  return { facts: current, cut };
}

// ================================================================ prompt

/** The user message: trusted headings around wrapped, untrusted data blocks. */
export function renderBriefUser(facts: BriefFacts, wrap: WrapUntrusted): string {
  const out: string[] = [`# Pull request #${facts.prNumber}`, '', '## Title', wrap('pr-title', facts.title), ''];

  out.push('## Description');
  out.push(facts.description ? wrap('pr-description', facts.description) : '(none)', '');

  out.push(`## Linked issues (${facts.issues.length})`);
  if (facts.issues.length === 0) out.push('(none)');
  for (const i of facts.issues) out.push(wrap(`issue-${i.number}`, `#${i.number} ${i.title}\n\n${i.body}`));
  out.push('');

  out.push('## Intent');
  if (!facts.intent) out.push('(no intent computed for this PR)');
  else {
    const it = facts.intent;
    if (it.stale) out.push('NOTE: this intent was computed for an older commit of the PR (stale).');
    out.push(
      wrap(
        'intent',
        [
          `category: ${it.category}`,
          `intent: ${it.text}`,
          ...(it.inScope.length ? ['in scope:', ...it.inScope.map((s) => `- ${s}`)] : []),
          ...(it.outOfScope.length ? ['out of scope:', ...it.outOfScope.map((s) => `- ${s}`)] : []),
          ...(it.riskAreas.length ? ['risk areas:', ...it.riskAreas.map((s) => `- ${s}`)] : []),
        ].join('\n'),
      ),
    );
  }
  out.push('');

  out.push('## Blast radius');
  if (!facts.blast) out.push('(unavailable)');
  else {
    const b = facts.blast;
    if (b.degraded) out.push(`NOTE: computed from a degraded index (${b.reason ?? 'unknown'}).`);
    out.push(
      wrap(
        'blast',
        [
          `summary: ${b.summary}`,
          `changed symbols (${b.symbols.length}):`,
          ...b.symbols.map((s) => `- ${s.kind} ${s.name} in ${s.file}`),
          `callers (${b.callers.length}):`,
          ...b.callers.map((c) => `- ${c.file}:${c.line} ${c.name} calls ${c.symbol}`),
        ].join('\n'),
      ),
    );
  }
  out.push('');

  out.push(`## Changed files (${facts.files.length})`);
  if (facts.files.length === 0) out.push('(none)');
  else {
    out.push(
      wrap(
        'pr-files',
        facts.files
          .map((f) => (facts.stats ? `${f.path} | +${f.additions} -${f.deletions} | ${f.role ?? 'unknown'}` : f.path))
          .join('\n'),
      ),
    );
  }
  out.push('');

  out.push(`## Attached specs (${facts.specs.length})`);
  if (facts.specs.length === 0) out.push('(none)');
  facts.specs.forEach((s, i) => out.push(wrap(`spec-${i + 1}`, `path: ${s.path}\n\n${s.text}`)));

  return out.join('\n');
}

export function buildBriefMessages(input: {
  systemPrompt: string;
  facts: BriefFacts;
  wrap: WrapUntrusted;
}): ChatMessage[] {
  return [
    { role: 'system', content: input.systemPrompt },
    { role: 'user', content: renderBriefUser(input.facts, input.wrap) },
  ];
}

// ========================================================== model answer

/**
 * What the model returns (strict json_schema: every field required, `nullable`
 * not `optional`). No length / size caps here — clipped in code (AC-6), so a
 * long answer is cut instead of failing the generation. An unknown severity
 * fails the parse (AC-32 → AC-23).
 */
export const BriefDraft = z.object({
  summary: z.string(),
  risks: z.array(
    z.object({
      title: z.string(),
      file: z.string(),
      line: z.number().int().nullable(),
      severity: RiskSeverity,
      explanation: z.string(),
    }),
  ),
  review_focus: z.array(
    z.object({
      file: z.string(),
      line: z.number().int().nullable(),
      reason: z.string(),
    }),
  ),
});
export type BriefDraft = z.infer<typeof BriefDraft>;

// ============================================================= grounding

export interface BriefGroundingContext {
  /** Paths of the PR's changed files. */
  prFiles: ReadonlySet<string>;
  /** Changed line ranges (new side, inclusive) per PR file. Never sent to the model. */
  hunks: ReadonlyMap<string, ReadonlyArray<readonly [number, number]>>;
  /** Blast-map files (changed-symbol + caller files) → first caller line, or null. */
  blastFiles: ReadonlyMap<string, number | null>;
}

/** New-side line ranges per file from a unified diff's hunk headers. */
export function hunkRanges(diff: {
  files: { path: string; hunks: { newStart: number; newLines: number }[] }[];
}): Map<string, Array<[number, number]>> {
  const out = new Map<string, Array<[number, number]>>();
  for (const f of diff.files) {
    const ranges = f.hunks
      .filter((h) => h.newLines > 0)
      .map((h): [number, number] => [h.newStart, h.newStart + h.newLines - 1]);
    out.set(f.path, [...(out.get(f.path) ?? []), ...ranges]);
  }
  return out;
}

/** Blast-map files → the first caller line in that file (AC-12), null for symbol-only files. */
export function blastFileLines(blast: BlastRadius | null): Map<string, number | null> {
  const out = new Map<string, number | null>();
  if (!blast) return out;
  for (const d of blast.downstream) {
    for (const c of d.callers) if (!out.has(c.file)) out.set(c.file, c.line);
  }
  for (const s of blast.changed_symbols) if (!out.has(s.file)) out.set(s.file, null);
  return out;
}

/**
 * Grounding sets from the facts actually SENT to the model (server/INSIGHTS
 * 2026-11-25): PR paths beyond the files cap, blast symbols/callers beyond
 * their caps and callers removed by `callers_cut` are not groundable. A sent
 * path must also be a real PR / blast-map path (a clipped path never matches).
 * Lines come from the sent callers (none once callers were cut).
 */
export function sentGroundingFiles(
  facts: Pick<BriefFacts, 'files' | 'blast'>,
  prPaths: readonly string[],
  blast: BlastRadius | null,
): { prFiles: Set<string>; blastFiles: Map<string, number | null> } {
  const sentPaths = new Set(facts.files.map((f) => f.path));
  const prFiles = new Set(prPaths.filter((p) => sentPaths.has(p)));
  const real = blastFileLines(blast);
  const blastFiles = new Map<string, number | null>();
  for (const c of facts.blast?.callers ?? []) {
    if (real.has(c.file) && !blastFiles.has(c.file)) blastFiles.set(c.file, c.line);
  }
  for (const s of facts.blast?.symbols ?? []) {
    if (real.has(s.file) && !blastFiles.has(s.file)) blastFiles.set(s.file, null);
  }
  return { prFiles, blastFiles };
}

/**
 * AC-10 / AC-11 / AC-12 — `file` must be a PR file or a blast-map file, else
 * the item is dropped. PR file: the line is kept only inside a changed hunk,
 * else null. Blast-only file: the blast map's first caller line.
 */
function groundRef(
  file: string,
  line: number | null,
  ctx: BriefGroundingContext,
): { file: string; line: number | null } | null {
  const path = normalizePath(file);
  if (path === '') return null;
  if (ctx.prFiles.has(path)) {
    const ranges = ctx.hunks.get(path) ?? [];
    const inside = line !== null && ranges.some(([a, b]) => line >= a && line <= b);
    return { file: path, line: inside ? line : null };
  }
  if (ctx.blastFiles.has(path)) return { file: path, line: ctx.blastFiles.get(path) ?? null };
  return null;
}

/** Drop ungrounded items and fix their lines; model order is kept (AC-9). */
export function groundBrief(
  draft: BriefDraft,
  ctx: BriefGroundingContext,
): { summary: string; risks: BriefRisk[]; review_focus: ReviewFocusItem[]; dropped: number } {
  let dropped = 0;
  const risks: BriefRisk[] = [];
  for (const r of draft.risks) {
    const ref = groundRef(r.file, r.line, ctx);
    if (!ref) dropped += 1;
    else risks.push({ ...r, ...ref });
  }
  const review_focus: ReviewFocusItem[] = [];
  for (const f of draft.review_focus) {
    const ref = groundRef(f.file, f.line, ctx);
    if (!ref) dropped += 1;
    else review_focus.push({ ...f, ...ref });
  }
  return { summary: draft.summary, risks, review_focus, dropped };
}

/** AC-6 .. AC-8 — caps and clips (plain text). Items past a cap count as dropped. */
export function clipBrief(brief: {
  summary: string;
  risks: BriefRisk[];
  review_focus: ReviewFocusItem[];
}): { summary: string; risks: BriefRisk[]; review_focus: ReviewFocusItem[]; dropped: number } {
  const dropped =
    Math.max(0, brief.risks.length - L.risks) + Math.max(0, brief.review_focus.length - L.focus);
  return {
    summary: plainText(brief.summary, L.summaryChars),
    risks: brief.risks.slice(0, L.risks).map((r) => ({
      title: oneLine(r.title, L.titleChars),
      file: r.file,
      line: r.line,
      severity: r.severity,
      explanation: plainText(r.explanation, L.explanationChars),
    })),
    review_focus: brief.review_focus.slice(0, L.focus).map((f) => ({
      file: f.file,
      line: f.line,
      reason: oneLine(f.reason, L.reasonChars),
    })),
    dropped,
  };
}

// =============================================================== timeout

export class BriefTimeoutError extends Error {
  constructor(ms: number) {
    super(`PR brief model call timed out after ${Math.round(ms / 1000)} s`);
    this.name = 'BriefTimeoutError';
  }
}

/** Reject with `BriefTimeoutError` after `ms`; the timer is always cleared. */
export function raceTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new BriefTimeoutError(ms)), ms);
  });
  return Promise.race([p, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}
