import { z } from 'zod';

/**
 * Project context (M5): the repo's tracked Markdown docs, attached per repo to
 * an agent or a skill and sent to the reviewer as one untrusted
 * `## Project context` block. Paths and doc text are author-controlled.
 */

/** Category taken from the doc path (first match: specs → docs → insights → other). */
export const DocCategory = z.enum(['specs', 'docs', 'insights', 'other']);
export type DocCategory = z.infer<typeof DocCategory>;

/** Why a doc could not be read at scan time. */
export const ProjectDocUnreadable = z.enum(['not_found', 'binary', 'too_large']);
export type ProjectDocUnreadable = z.infer<typeof ProjectDocUnreadable>;

/** One scanned `*.md` file at the scanned commit. */
export const ProjectDoc = z.object({
  /** Repo-relative path, byte-exact (may contain non-ASCII). */
  path: z.string(),
  category: DocCategory,
  size_bytes: z.number().int().nonnegative(),
  /** Tokens of the rendered (possibly truncated) block; null when unreadable. */
  tokens: z.number().int().nonnegative().nullable(),
  /** True when the text was cut to the per-doc token cap. */
  truncated: z.boolean(),
  unreadable: ProjectDocUnreadable.nullable(),
});
export type ProjectDoc = z.infer<typeof ProjectDoc>;

/** How many agents / skills attach a doc in this repo. */
export const ProjectDocUsedBy = z.object({
  agents: z.number().int().nonnegative(),
  skills: z.number().int().nonnegative(),
});
export type ProjectDocUsedBy = z.infer<typeof ProjectDocUsedBy>;

export const ProjectDocListState = z.enum(['ok', 'not_cloned', 'never_scanned']);
export type ProjectDocListState = z.infer<typeof ProjectDocListState>;

/** `GET /repos/:id/context` and `POST /repos/:id/context/refresh`. */
export const ProjectDocList = z.object({
  state: ProjectDocListState,
  commit_sha: z.string().nullable(),
  scanned_at: z.string().nullable(),
  /** Every tracked `*.md` found, before the list cap. */
  total_found: z.number().int().nonnegative(),
  /** Sorted by path (byte order), at most the list cap. */
  docs: z.array(ProjectDoc),
  /** Keyed by doc path. */
  used_by: z.record(z.string(), ProjectDocUsedBy),
});
export type ProjectDocList = z.infer<typeof ProjectDocList>;

/** `GET /repos/:id/context/doc?path=` — the raw (untrusted) doc text at the scanned sha. */
export const ProjectDocPreview = z.object({
  path: z.string(),
  commit_sha: z.string(),
  text: z.string(),
});
export type ProjectDocPreview = z.infer<typeof ProjectDocPreview>;

/** Why an attached doc was not sent in a run. */
export const ProjectContextSkipReason = z.enum(['not_found', 'binary', 'too_large', 'budget']);
export type ProjectContextSkipReason = z.infer<typeof ProjectContextSkipReason>;

export const ProjectContextSourceKind = z.enum(['agent', 'skill']);
export type ProjectContextSourceKind = z.infer<typeof ProjectContextSourceKind>;

/** One attached doc in send order: a run's trace entry, or a planned entry on a Context tab. */
export const ProjectContextEntry = z.object({
  path: z.string(),
  source_kind: ProjectContextSourceKind,
  /** Agent or skill name the doc came from (first position after dedupe). */
  source_name: z.string(),
  commit_sha: z.string().nullable(),
  tokens: z.number().int().nonnegative().nullable(),
  truncated: z.boolean(),
  status: z.enum(['sent', 'skipped']),
  skip_reason: ProjectContextSkipReason.nullish(),
});
export type ProjectContextEntry = z.infer<typeof ProjectContextEntry>;

/** Why no project context block could be built for a run. */
export const ProjectContextUnavailable = z.enum(['no_clone', 'no_base_branch']);
export type ProjectContextUnavailable = z.infer<typeof ProjectContextUnavailable>;

export const MAX_ATTACHED_DOCS = 500;

/** `PUT /agents/:id/context` and `PUT /skills/:id/context` body: the full ordered list. */
export const ContextAttachmentsInput = z.object({
  repo_id: z.string().min(1),
  paths: z
    .array(z.string().min(1).max(4096))
    .max(MAX_ATTACHED_DOCS)
    .refine((paths) => new Set(paths).size === paths.length, {
      message: 'paths must be unique',
    }),
});
export type ContextAttachmentsInput = z.infer<typeof ContextAttachmentsInput>;

/** A doc an agent receives through one of its linked skills. */
export const InheritedProjectDoc = z.object({
  path: z.string(),
  skill_id: z.string(),
  skill_name: z.string(),
});
export type InheritedProjectDoc = z.infer<typeof InheritedProjectDoc>;

/** `GET|PUT /agents/:id/context?repo_id=`. */
export const AgentProjectContext = z.object({
  /** The agent's own attached paths, in order. */
  attached: z.array(z.string()),
  inherited: z.array(InheritedProjectDoc),
  /** Resolved send plan (agent docs, then each skill's), deduped. */
  plan: z.array(ProjectContextEntry),
  total_tokens: z.number().int().nonnegative(),
  /** Attached paths that are not in the last scan. */
  missing: z.array(z.string()),
});
export type AgentProjectContext = z.infer<typeof AgentProjectContext>;

/** `GET|PUT /skills/:id/context?repo_id=`. */
export const SkillProjectContext = z.object({
  attached: z.array(z.string()),
  plan: z.array(ProjectContextEntry),
  total_tokens: z.number().int().nonnegative(),
  missing: z.array(z.string()),
});
export type SkillProjectContext = z.infer<typeof SkillProjectContext>;
