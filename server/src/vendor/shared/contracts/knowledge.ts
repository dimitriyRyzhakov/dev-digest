import { z } from 'zod';

/**
 * Conformance, Onboarding Tour, Eval, Memory, Conventions, Skills,
 * Agents and their DTOs.
 */

// ---- Conformance ----
export const ConformanceStatus = z.enum(['implemented', 'missing', 'out_of_scope']);
export type ConformanceStatus = z.infer<typeof ConformanceStatus>;

export const ConformanceItem = z.object({
  requirement: z.string(),
  status: ConformanceStatus,
  evidence_file: z.string().nullish(),
  notes: z.string().nullish(),
});
export type ConformanceItem = z.infer<typeof ConformanceItem>;

export const Conformance = z.object({
  spec_id: z.string(),
  spec_title: z.string(),
  items: z.array(ConformanceItem),
  completeness_pct: z.number().min(0).max(100),
});
export type Conformance = z.infer<typeof Conformance>;

// ---- Onboarding Tour (M5) ----
// One stored tour per repo (`onboarding.json`). Every path / command in it was
// grounded by the server against the files sent to the model; the model text
// itself is untrusted (render Markdown escaped, Mermaid in strict mode).
export const TourStatus = z.enum(['complete', 'skeleton', 'partial_index']);
export type TourStatus = z.infer<typeof TourStatus>;

export const TourComplexity = z.enum(['low', 'medium', 'high']);
export type TourComplexity = z.infer<typeof TourComplexity>;

export const TourSectionId = z.enum([
  'architecture',
  'critical_paths',
  'run_locally',
  'reading_path',
  'first_tasks',
]);
export type TourSectionId = z.infer<typeof TourSectionId>;

/** Mermaid node class the model may use (`:::entry` etc.); the client styles each kind. */
export const TourNodeKind = z.enum(['entry', 'layer', 'external']);
export type TourNodeKind = z.infer<typeof TourNodeKind>;

/** Why a section is incomplete or empty; shared by every section. */
const TourSectionNotes = {
  /** e.g. "index incomplete" — the section was built from facts only. */
  incomplete_reason: z.string().nullable(),
  /** `model_required` = the section has no deterministic fallback (skeleton). */
  empty_reason: z.enum(['model_required']).nullable(),
};

export const TourDiagram = z.object({
  mermaid: z.string(),
  text_alternative: z.string(),
});
export type TourDiagram = z.infer<typeof TourDiagram>;

export const TourArchitecture = z.object({
  ...TourSectionNotes,
  /** Markdown; null in a skeleton. */
  prose: z.string().nullable(),
  /** Null when absent or when it failed the flowchart validator. */
  diagram: TourDiagram.nullable(),
  stack: z.array(z.string()),
  top_level: z.array(z.string()),
});
export type TourArchitecture = z.infer<typeof TourArchitecture>;

export const TourCriticalPath = z.object({ path: z.string(), reason: z.string().nullable() });
export type TourCriticalPath = z.infer<typeof TourCriticalPath>;

export const TourRunStep = z.object({ command: z.string(), comment: z.string().nullable() });
export type TourRunStep = z.infer<typeof TourRunStep>;

export const TourReadingStep = z.object({ path: z.string(), why: z.string().nullable() });
export type TourReadingStep = z.infer<typeof TourReadingStep>;

export const TourFirstTask = z.object({
  title: z.string(),
  path: z.string(),
  complexity: TourComplexity,
});
export type TourFirstTask = z.infer<typeof TourFirstTask>;

export const TourSections = z.object({
  architecture: TourArchitecture,
  critical_paths: z.object({ ...TourSectionNotes, items: z.array(TourCriticalPath) }),
  run_locally: z.object({ ...TourSectionNotes, items: z.array(TourRunStep) }),
  reading_path: z.object({ ...TourSectionNotes, items: z.array(TourReadingStep) }),
  first_tasks: z.object({ ...TourSectionNotes, items: z.array(TourFirstTask) }),
});
export type TourSections = z.infer<typeof TourSections>;

/** The stored tour (jsonb `onboarding.json`). A row that fails this parse reads as "no tour yet". */
export const OnboardingTour = z.object({
  status: TourStatus,
  /** Why the tour is a skeleton / partial (model failure, index incomplete); null when complete. */
  reason: z.string().nullable(),
  /** Index commit the tour was built from (compare with `index.commit_sha` for staleness). */
  commit_sha: z.string(),
  /** ISO timestamp. */
  generated_at: z.string(),
  /** Model id; null for a skeleton built without a model answer. */
  model: z.string().nullable(),
  /** Provider-reported cost; null when the provider gives none. */
  cost_usd: z.number().nullable(),
  files_indexed: z.number().int(),
  /** Items removed by grounding, caps or the input budget. */
  dropped_count: z.number().int(),
  sections: TourSections,
});
export type OnboardingTour = z.infer<typeof OnboardingTour>;

/** repo-intel index status as the tour page sees it. */
export const TourIndexStatus = z.enum(['full', 'partial', 'degraded', 'failed']);
export type TourIndexStatus = z.infer<typeof TourIndexStatus>;

/** GET /repos/:id/onboarding */
export const OnboardingTourState = z.object({
  /** Null = "no tour yet" (none stored, or stored in an old shape). */
  tour: OnboardingTour.nullable(),
  index: z.object({
    indexed: z.boolean(),
    status: TourIndexStatus.nullable(),
    reason: z.string().nullable(),
    /** Current index commit; null when not indexed. */
    commit_sha: z.string().nullable(),
    files_indexed: z.number().int(),
  }),
  generation: z.object({
    running: z.boolean(),
    job_id: z.string().nullable(),
    /** Failure of the last generation that kept the previous tour. */
    last_error: z.string().nullable(),
    /** ISO timestamp. */
    last_error_at: z.string().nullable(),
  }),
});
export type OnboardingTourState = z.infer<typeof OnboardingTourState>;

/** POST /repos/:id/onboarding/generate — 202 accepted / running, 200 not_indexed. */
export const OnboardingGenerateResult = z.object({
  state: z.enum(['accepted', 'running', 'not_indexed']),
  job_id: z.string().nullable(),
});
export type OnboardingGenerateResult = z.infer<typeof OnboardingGenerateResult>;

// ---- Eval ----
export const EvalPerTrace = z.object({
  name: z.string(),
  pass: z.boolean(),
  expected: z.unknown(),
  actual: z.unknown(),
});
export type EvalPerTrace = z.infer<typeof EvalPerTrace>;

export const EvalRun = z.object({
  recall: z.number().min(0).max(1),
  precision: z.number().min(0).max(1),
  citation_accuracy: z.number().min(0).max(1),
  traces_passed: z.number().int(),
  traces_total: z.number().int(),
  duration_ms: z.number().int(),
  cost_usd: z.number().nullable(),
  per_trace: z.array(EvalPerTrace),
});
export type EvalRun = z.infer<typeof EvalRun>;

export const EvalOwnerKind = z.enum(['skill', 'agent']);
export type EvalOwnerKind = z.infer<typeof EvalOwnerKind>;

export const EvalCase = z.object({
  id: z.string(),
  owner_kind: EvalOwnerKind,
  owner_id: z.string(),
  name: z.string(),
  input_diff: z.string(),
  input_files: z.unknown(),
  input_meta: z.unknown(),
  expected_output: z.unknown(),
  notes: z.string().nullish(),
});
export type EvalCase = z.infer<typeof EvalCase>;

// ---- Memory ----
export const MemoryScope = z.enum(['repo', 'global', 'team']);
export type MemoryScope = z.infer<typeof MemoryScope>;

export const MemoryKind = z.enum([
  'decision',
  'convention',
  'preference',
  'fact',
  'learning',
]);
export type MemoryKind = z.infer<typeof MemoryKind>;

export const MemorySource = z.object({
  pr: z.number().int().nullish(),
  context: z.string(),
});
export type MemorySource = z.infer<typeof MemorySource>;

export const MemoryItem = z.object({
  content: z.string(),
  scope: MemoryScope,
  kind: MemoryKind,
  confidence: z.number().min(0).max(1),
  sources: z.array(MemorySource),
});
export type MemoryItem = z.infer<typeof MemoryItem>;

// ---- Skills ----
export const SkillType = z.enum(['rubric', 'convention', 'security', 'custom']);
export type SkillType = z.infer<typeof SkillType>;

export const SkillSource = z.enum([
  'manual',
  'imported_url',
  'imported_file',
  'extracted',
  'community',
]);
export type SkillSource = z.infer<typeof SkillSource>;

export const Skill = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  type: SkillType,
  source: SkillSource,
  body: z.string(),
  enabled: z.boolean(),
  version: z.number().int(),
  evidence_files: z.array(z.string()).nullish(),
});
export type Skill = z.infer<typeof Skill>;

/** Create body for POST /skills. The description is the skill's interface: a directive. */
export const SkillInput = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(500),
  type: SkillType,
  body: z.string().trim().min(1).max(20_000),
  source: z.enum(['manual', 'imported_file']).optional(),
});
export type SkillInput = z.infer<typeof SkillInput>;

/** Patch body for PATCH /skills/:id. A changed body bumps the skill version. */
export const SkillPatch = SkillInput.omit({ source: true })
  .partial()
  .extend({ enabled: z.boolean().optional() });
export type SkillPatch = z.infer<typeof SkillPatch>;

/** One immutable body snapshot (GET /skills/:id/versions, newest first). */
export const SkillVersion = z.object({
  version: z.number().int(),
  body: z.string(),
  created_at: z.string(),
});
export type SkillVersion = z.infer<typeof SkillVersion>;

/** Usage of a skill (GET /skills/:id/stats). Runs are counted from run traces. */
export const SkillStats = z.object({
  /** Agents that would send it now: link enabled (skill enabled globally is shown separately). */
  used_by: z.number().int(),
  agents: z.array(
    z.object({ id: z.string(), name: z.string(), link_enabled: z.boolean(), agent_enabled: z.boolean() }),
  ),
  /** Review runs in the last 30 days whose prompt included this skill. */
  runs_30d: z.number().int(),
  /** Of all runs of agents that link it (30 days), the share that included it, 0–100; null without runs. */
  pull_rate: z.number().nullable(),
  last_used_at: z.string().nullable(),
});
export type SkillStats = z.infer<typeof SkillStats>;

/** A file inside an imported archive that was NOT used (never inflated, never run). */
export const IgnoredSkillFile = z.object({
  path: z.string(),
  reason: z.string(),
});
export type IgnoredSkillFile = z.infer<typeof IgnoredSkillFile>;

/** Result of POST /skills/import/preview — parsed, NOT persisted. */
export const SkillImportPreview = z.object({
  name: z.string(),
  description: z.string(),
  type: SkillType,
  body: z.string(),
  source_file: z.string(),
  ignored_files: z.array(IgnoredSkillFile),
  warnings: z.array(z.string()),
});
export type SkillImportPreview = z.infer<typeof SkillImportPreview>;

export const CommunitySkill = z.object({
  name: z.string(),
  repo: z.string(),
  stars: z.number().int(),
  lang: z.string(),
  desc: z.string(),
});
export type CommunitySkill = z.infer<typeof CommunitySkill>;

// ---- Conventions ----
export const ConventionStatus = z.enum(['pending', 'accepted', 'rejected']);
export type ConventionStatus = z.infer<typeof ConventionStatus>;

/**
 * A house rule drafted by the conventions extractor. Every stored candidate is
 * grounded: its file exists in the clone and contains its snippet (checked by
 * code, not the model). `accepted` is derived: `status === 'accepted'`.
 */
export const ConventionCandidate = z.object({
  id: z.string(),
  rule: z.string(),
  evidence_path: z.string(),
  evidence_snippet: z.string(),
  /** 1-based inclusive line range of the snippet in `evidence_path`. */
  evidence_start_line: z.number().int().nullish(),
  evidence_end_line: z.number().int().nullish(),
  confidence: z.number().min(0).max(1),
  /** Short topic tag ("error handling", "api layer"); null for older candidates. */
  category: z.string().nullish(),
  accepted: z.boolean(),
  status: ConventionStatus,
  created_at: z.string(),
});
export type ConventionCandidate = z.infer<typeof ConventionCandidate>;

/** GET /repos/:id/conventions — newest first; last_scan_at = newest candidate. */
export const ConventionList = z.object({
  candidates: z.array(ConventionCandidate),
  last_scan_at: z.string().nullable(),
  /** Files (configs + samples) the latest scan sent to the model; null before any scan. */
  sample_files: z.number().int().nullish(),
});
export type ConventionList = z.infer<typeof ConventionList>;

/** PATCH /conventions/:id — edit the rule text and/or set the status. */
export const ConventionPatch = z
  .object({
    rule: z.string().trim().min(1).max(500).optional(),
    status: ConventionStatus.optional(),
  })
  .refine((p) => p.rule !== undefined || p.status !== undefined, {
    message: 'Nothing to change',
  });
export type ConventionPatch = z.infer<typeof ConventionPatch>;

/** POST /repos/:id/conventions/extract — the repo's list after the run. */
export const ConventionExtractResult = z.object({
  candidates: z.array(ConventionCandidate),
  /** Model candidates dropped because their evidence was not found in the repo. */
  dropped: z.number().int(),
  cost_usd: z.number().nullable(),
});
export type ConventionExtractResult = z.infer<typeof ConventionExtractResult>;

/**
 * POST /repos/:id/conventions/skill — merge the accepted candidates into one
 * skill. type ('convention') and source ('extracted') are fixed by the server.
 */
export const ConventionSkillInput = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(500),
  body: z.string().trim().min(1).max(20_000),
  enabled: z.boolean(),
});
export type ConventionSkillInput = z.infer<typeof ConventionSkillInput>;

// ---- Agents ----
// 'openrouter' routes through the OpenAI-compatible API (OpenAIProvider with a
// custom baseURL) — used by the CI runner for cheap models (DeepSeek/GLM/MiniMax).
export const Provider = z.enum(['openai', 'anthropic', 'openrouter']);
export type Provider = z.infer<typeof Provider>;

// Review execution strategy (matches @devdigest/reviewer-core's ReviewStrategy):
//  - single-pass: send the WHOLE diff in ONE model call (default)
//  - map-reduce:  one model call PER changed file (for very large diffs)
//  - auto:        single-pass, switching to map-reduce when the diff is large
export const ReviewStrategy = z.enum(['single-pass', 'map-reduce', 'auto']);
export type ReviewStrategy = z.infer<typeof ReviewStrategy>;

// CI gate policy — when a review should BLOCK (REQUEST_CHANGES + fail the check)
// vs just comment. Deterministic from finding severities, NOT the model's verdict:
//  - never:    never block, always comment (advisory only)
//  - critical: block iff >=1 CRITICAL finding (default)
//  - warning:  block iff >=1 WARNING or CRITICAL finding
//  - any:      block iff >=1 finding of any severity
export const CiFailOn = z.enum(['never', 'critical', 'warning', 'any']);
export type CiFailOn = z.infer<typeof CiFailOn>;

export const Agent = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  provider: Provider,
  model: z.string(),
  system_prompt: z.string(),
  output_schema: z.unknown().nullish(),
  enabled: z.boolean(),
  version: z.number().int(),
  strategy: ReviewStrategy.default('single-pass'),
  ci_fail_on: CiFailOn.default('critical'),
  // Inject repo-intel context (repo skeleton + callers + rank note) into this
  // agent's review prompt. Default on; gated again by the global flag.
  repo_intel: z.boolean().default(true),
  // Number of skills linked AND enabled for this agent (M2). Read-only.
  skill_count: z.number().int().optional(),
});
export type Agent = z.infer<typeof Agent>;

export const AgentSkillLink = z.object({
  agent_id: z.string(),
  skill_id: z.string(),
  order: z.number().int(),
  // Per-agent switch: a linked-but-disabled skill keeps its position but is not sent.
  enabled: z.boolean(),
});
export type AgentSkillLink = z.infer<typeof AgentSkillLink>;

// The immutable config snapshot captured in `agent_versions` whenever an agent's
// config changes (everything but `enabled`). Mirrors the shape written by the
// agents repository — provider/model/prompt/output_schema/strategy/gate/repo_intel
// plus the ordered skill ids linked at snapshot time. Used for reproducibility
// (eval replays a past version) and for surfacing an agent's edit history.
export const AgentVersionConfig = z.object({
  provider: Provider,
  model: z.string(),
  system_prompt: z.string(),
  output_schema: z.unknown().nullish(),
  strategy: ReviewStrategy,
  ci_fail_on: CiFailOn,
  repo_intel: z.boolean(),
  skills: z.array(z.string()),
});
export type AgentVersionConfig = z.infer<typeof AgentVersionConfig>;

export const AgentVersion = z.object({
  agent_id: z.string(),
  version: z.number().int(),
  config: AgentVersionConfig,
  created_at: z.string(),
});
export type AgentVersion = z.infer<typeof AgentVersion>;
