import { z } from 'zod';

/**
 * PR Brief building blocks: Intent, Blast radius, Risks, PR History,
 * Smart Diff. Composed into PrBrief.
 */

// ---- Intent ----
export const Intent = z.object({
  intent: z.string(),
  in_scope: z.array(z.string()),
  out_of_scope: z.array(z.string()),
});
export type Intent = z.infer<typeof Intent>;

// ---- Intent layer (M3): classification, evidence, unresolved refs ----
/** Conventional Commits meaning, plus security / deps / revert / unknown. */
export const IntentCategory = z.enum([
  'feat',
  'fix',
  'refactor',
  'perf',
  'docs',
  'test',
  'build',
  'ci',
  'chore',
  'style',
  'security',
  'deps',
  'revert',
  'unknown',
]);
export type IntentCategory = z.infer<typeof IntentCategory>;

/** Evidence level computed in code (never taken from the model). */
export const IntentConfidenceLevel = z.enum(['high', 'medium', 'low']);
export type IntentConfidenceLevel = z.infer<typeof IntentConfidenceLevel>;

export const IntentSourceKind = z.enum([
  'title',
  'description',
  'ticket',
  'spec',
  'branch',
  'commits',
  'paths',
]);
export type IntentSourceKind = z.infer<typeof IntentSourceKind>;

/** One input actually sent to the classifier. */
export const IntentSource = z.object({
  kind: IntentSourceKind,
  ref: z.string(),
  /** How it was obtained: GitHub API, blob at head sha, working tree, PR diff, PR row. */
  via: z.enum(['github', 'head', 'worktree', 'diff', 'pr']).nullish(),
  chars: z.number().int(),
  truncated: z.boolean(),
});
export type IntentSource = z.infer<typeof IntentSource>;

/** A ticket / spec / link found in PR text that was NOT read, and why. */
export const IntentUnresolvedRef = z.object({
  kind: z.enum(['ticket', 'spec', 'link']),
  ref: z.string(),
  host: z.string().nullish(),
  reason: z.enum([
    'external_host',
    'other_repo',
    'not_found',
    'no_github_token',
    'ext_not_allowed',
    'unsafe_path',
    'limit',
  ]),
});
export type IntentUnresolvedRef = z.infer<typeof IntentUnresolvedRef>;

/** A model-cited signal, kept only when it names a source that was sent. */
export const IntentSignal = z.object({
  source: IntentSourceKind,
  ref: z.string().nullish(),
  note: z.string(),
});
export type IntentSignal = z.infer<typeof IntentSignal>;

/** What kind of risk a change area carries (hint for reviewers, never a finding). */
export const IntentRiskKind = z.enum([
  'auth',
  'security',
  'dependency',
  'data',
  'migration',
  'performance',
  'api',
  'config',
  'other',
]);
export type IntentRiskKind = z.infer<typeof IntentRiskKind>;

/** A risk area: derived by code from the diff (`code`) or by the classifier (`model`). */
export const IntentRiskArea = z.object({
  kind: IntentRiskKind,
  label: z.string().max(80),
  origin: z.enum(['code', 'model']),
});
export type IntentRiskArea = z.infer<typeof IntentRiskArea>;

// ---- Blast radius ----
export const ChangedSymbol = z.object({
  name: z.string(),
  file: z.string(),
  kind: z.string(),
});
export type ChangedSymbol = z.infer<typeof ChangedSymbol>;

export const BlastCaller = z.object({
  name: z.string(),
  file: z.string(),
  line: z.number().int(),
});
export type BlastCaller = z.infer<typeof BlastCaller>;

export const DownstreamImpact = z.object({
  symbol: z.string(),
  callers: z.array(BlastCaller),
  endpoints_affected: z.array(z.string()),
  crons_affected: z.array(z.string()),
});
export type DownstreamImpact = z.infer<typeof DownstreamImpact>;

/** Why a blast radius was computed from a degraded source (or not at all). */
export const BlastDegradedReason = z.enum([
  'flag_off',
  'index_failed',
  'index_partial',
  'repo_too_large',
  'no_data',
]);
export type BlastDegradedReason = z.infer<typeof BlastDegradedReason>;

export const BlastRadius = z.object({
  changed_symbols: z.array(ChangedSymbol),
  downstream: z.array(DownstreamImpact),
  summary: z.string(),
  degraded: z.boolean().optional(),
  reason: BlastDegradedReason.optional(),
});
export type BlastRadius = z.infer<typeof BlastRadius>;

// ---- Risks ----
export const RiskSeverity = z.enum(['high', 'medium', 'low']);
export type RiskSeverity = z.infer<typeof RiskSeverity>;

export const Risk = z.object({
  kind: z.string(),
  title: z.string(),
  explanation: z.string(),
  severity: RiskSeverity,
  file_refs: z.array(z.string()),
});
export type Risk = z.infer<typeof Risk>;

export const Risks = z.object({
  risks: z.array(Risk),
});
export type Risks = z.infer<typeof Risks>;

// ---- PR History ----
export const PrHistoryItem = z.object({
  pr_number: z.number().int(),
  title: z.string(),
  merged_at: z.string(),
  author: z.string(),
  files_overlap: z.array(z.string()),
  notes: z.string(),
});
export type PrHistoryItem = z.infer<typeof PrHistoryItem>;

export const PrHistory = z.object({
  history: z.array(PrHistoryItem),
});
export type PrHistory = z.infer<typeof PrHistory>;

// ---- Smart Diff ----
/** Reviewer reading order: core → tests → wiring → docs → boilerplate. */
export const SmartDiffRole = z.enum(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
export type SmartDiffRole = z.infer<typeof SmartDiffRole>;

export const SmartDiffFile = z.object({
  path: z.string(),
  pseudocode_summary: z.string().nullish(),
  additions: z.number().int(),
  deletions: z.number().int(),
  finding_lines: z.array(z.number().int()),
});
export type SmartDiffFile = z.infer<typeof SmartDiffFile>;

export const SmartDiffGroup = z.object({
  role: SmartDiffRole,
  files: z.array(SmartDiffFile),
});
export type SmartDiffGroup = z.infer<typeof SmartDiffGroup>;

export const ProposedSplit = z.object({
  name: z.string(),
  files: z.array(z.string()),
});
export type ProposedSplit = z.infer<typeof ProposedSplit>;

export const SmartDiff = z.object({
  groups: z.array(SmartDiffGroup),
  split_suggestion: z.object({
    too_big: z.boolean(),
    total_lines: z.number().int(),
    proposed_splits: z.array(ProposedSplit),
  }),
});
export type SmartDiff = z.infer<typeof SmartDiff>;

// ---- PR Brief (M5, stored in pr_brief.json) ----
/** One risk area of a generated brief; `file` is a PR file or a blast-map file. */
export const BriefRisk = z.object({
  title: z.string(),
  file: z.string(),
  /** Null when the model gave none or it fell outside the file's changed hunks. */
  line: z.number().int().nullable(),
  severity: RiskSeverity,
  explanation: z.string(),
});
export type BriefRisk = z.infer<typeof BriefRisk>;

/** One Review focus item; list order = reading order (most important first). */
export const ReviewFocusItem = z.object({
  file: z.string(),
  line: z.number().int().nullable(),
  reason: z.string(),
});
export type ReviewFocusItem = z.infer<typeof ReviewFocusItem>;

/** An input the generation did not have, had degraded, or cut to fit the token budget. */
export const BriefMissingInput = z.enum([
  'no_intent',
  'intent_stale',
  'blast_unavailable',
  'blast_degraded',
  'no_changed_files',
  'specs_cut',
  'issue_cut',
  'description_cut',
  'callers_cut',
  'stats_cut',
]);
export type BriefMissingInput = z.infer<typeof BriefMissingInput>;

/** The stored, generated brief of one PR. */
export const PrBrief = z.object({
  summary: z.string(),
  risks: z.array(BriefRisk),
  review_focus: z.array(ReviewFocusItem),
  /** The PR head SHA the brief was generated for. */
  head_sha: z.string(),
  missing_inputs: z.array(BriefMissingInput),
  model: z.string(),
  cost_usd: z.number().nullable(),
  tokens_in: z.number().int(),
  tokens_out: z.number().int(),
  /** ISO timestamp. */
  generated_at: z.string(),
});
export type PrBrief = z.infer<typeof PrBrief>;

/** Response of `GET` / `POST /pulls/:id/brief`; `brief` is null until one is generated. */
export const PrBriefResponse = z.object({ brief: PrBrief.nullable() });
export type PrBriefResponse = z.infer<typeof PrBriefResponse>;
