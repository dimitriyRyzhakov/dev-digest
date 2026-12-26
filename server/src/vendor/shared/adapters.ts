import { z } from 'zod';
import type {
  PrMeta,
  PrDetail,
  IssueMeta,
  PrReviewComment,
} from './contracts/platform.js';

/**
 * Adapter interfaces. ALL external calls go behind these interfaces.
 * Real implementations live in `apps/api/src/adapters/*`; mock implementations
 * live alongside for tests/dev (Services depend on the interface, not the impl).
 */

// ---------- LLM ----------
export const ModelInfo = z.object({
  id: z.string(),
  provider: z.enum(['openai', 'anthropic', 'openrouter']),
  label: z.string().nullish(),
  created: z.number().int().nullish(),
  /** Pricing in USD per 1M tokens (when the provider exposes it, e.g. OpenRouter). */
  pricing: z
    .object({ promptPerM: z.number(), completionPerM: z.number() })
    .nullish(),
  /** Max context window in tokens (when the provider exposes it). */
  contextLength: z.number().int().nullish(),
});
export type ModelInfo = z.infer<typeof ModelInfo>;

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface CompletionRequest {
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}

export interface CompletionResult {
  text: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
}

/**
 * Structured-output request. `schema` is a Zod schema; `schemaName` names the
 * tool / json_schema. `maxRetries` controls reprompt-on-error.
 */
export interface StructuredRequest<T> {
  model: string;
  schema: z.ZodType<T>;
  schemaName: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  maxRetries?: number;
  /**
   * OpenRouter session id — groups related generations (e.g. all map-reduce
   * chunks of one review) into a session in the OpenRouter dashboard. Sent as
   * the `session_id` body field; ignored by providers that don't support it.
   */
  sessionId?: string;
}

export interface StructuredResult<T> {
  data: T;
  model: string;
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
  raw: string;
  attempts: number;
}

export interface LLMProvider {
  readonly id: 'openai' | 'anthropic' | 'openrouter';
  listModels(): Promise<ModelInfo[]>;
  complete(req: CompletionRequest): Promise<CompletionResult>;
  completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>>;
  embed(texts: string[]): Promise<number[][]>;
}

// ---------- Embedder ----------
export interface Embedder {
  /** OpenAI text-embedding-3-small → 1536 dims. */
  embed(texts: string[]): Promise<number[][]>;
  readonly dims: number;
}

// ---------- GitHub (Octokit REST, thin) ----------
export interface RepoRef {
  owner: string;
  name: string;
}

export interface GitHubReviewPayload {
  body: string;
  event: 'APPROVE' | 'REQUEST_CHANGES' | 'COMMENT';
  comments?: { path: string; line: number; body: string }[];
}

/** Create one standalone inline review comment (or a reply to a thread). */
export interface CreateReviewCommentInput {
  /** Head commit the comment pins to (GitHub requires commit_id). */
  commitId: string;
  path: string;
  line: number;
  side?: 'LEFT' | 'RIGHT';
  body: string;
  /** When set, post as a reply to that comment's thread instead of a new one. */
  inReplyTo?: number;
}

export interface OpenPrPayload {
  title: string;
  head: string;
  base: string;
  body: string;
}

/** A single file to write in a commit (path relative to repo root + UTF-8 text). */
export interface CommitFile {
  path: string;
  contents: string;
}

export interface CommitFilesPayload {
  /** Branch to create-or-update with the commit (e.g. "devdigest/ci"). */
  branch: string;
  /** Base branch to fork from when `branch` does not yet exist (e.g. "main"). */
  base: string;
  message: string;
  files: CommitFile[];
  /** Start from `base` even when `branch` exists, dropping its old commits. */
  reset?: boolean;
}

/** A finished `pull_request` run of one GitHub Actions workflow. */
export interface GhWorkflowRun {
  id: string;
  /** 1 for the first execution, +1 for each re-run. */
  attempt: number;
  /** GitHub's conclusion ("success", "failure", "skipped", …). */
  conclusion: string | null;
  /** ISO time; stays the same across re-runs. */
  created_at: string;
  /** ISO start time of the latest attempt. */
  started_at: string | null;
  html_url: string;
  head_branch: string | null;
  /** The run's code comes from another (or a deleted) repository. */
  from_fork: boolean;
  pr_number: number | null;
}

export interface GitHubClient {
  listPullRequests(repo: RepoRef): Promise<PrMeta[]>;
  getPullRequest(repo: RepoRef, n: number): Promise<PrDetail>;
  postReview(repo: RepoRef, n: number, review: GitHubReviewPayload): Promise<{ id: string }>;
  /** List inline review comments on a PR (for the "Files changed" tab). */
  listReviewComments(repo: RepoRef, n: number): Promise<PrReviewComment[]>;
  /** Create one inline review comment (or reply) on a PR; returns the new comment. */
  createReviewComment(
    repo: RepoRef,
    n: number,
    input: CreateReviewCommentInput,
  ): Promise<PrReviewComment>;
  openPullRequest(repo: RepoRef, payload: OpenPrPayload): Promise<{ url: string }>;
  /**
   * Commit `files` onto `branch` as ONE atomic commit (Git Data API: blobs →
   * tree → commit → ref). Creates the branch from `base` if missing, else
   * fast-forwards it. Idempotent: re-publishing just adds a new commit.
   */
  commitFiles(repo: RepoRef, payload: CommitFilesPayload): Promise<{ branch: string }>;
  /** The open PR whose head is `branch`, if any (so re-publish reuses it). */
  findOpenPr(repo: RepoRef, branch: string): Promise<{ url: string } | null>;
  getDefaultBranch(repo: RepoRef): Promise<string>;
  /** Entry names of directory `path` at `ref`; `[]` when it does not exist. */
  listDir(repo: RepoRef, path: string, ref: string): Promise<string[]>;
  /**
   * Finished `pull_request` runs of `workflowFile` created at or after
   * `createdSince` (ISO time); `[]` when the workflow does not exist.
   */
  listWorkflowRuns(
    repo: RepoRef,
    workflowFile: string,
    createdSince: string,
  ): Promise<GhWorkflowRun[]>;
  /**
   * Zip bytes of the run's newest artifact called `name` created at or after
   * `notBefore` (ISO time); `null` when missing, expired or over `maxBytes`.
   */
  downloadRunArtifact(
    repo: RepoRef,
    runId: string,
    opts: { name: string; notBefore: string; maxBytes: number },
  ): Promise<Uint8Array | null>;
  getIssue(repo: RepoRef, n: number): Promise<IssueMeta>;
  /** GET /user — for "posting as @user". */
  currentLogin(): Promise<string>;
}

// ---------- Git (simple-git, heavy) ----------
export interface CloneOptions {
  depth?: number;
  branch?: string;
}

export interface DiffHunk {
  file: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  /** Lines present in the *new* file covered by this hunk (for grounding). */
  newLineNumbers: number[];
}

export interface UnifiedDiff {
  raw: string;
  files: { path: string; additions: number; deletions: number; hunks: DiffHunk[] }[];
}

export interface BlameLine {
  line: number;
  sha: string;
  author: string;
  date: string;
  summary: string;
}

export interface GitCommit {
  sha: string;
  message: string;
  author: string;
  date: string;
}

/** A commit from `GitClient.logPaths`; `message` is the subject line only. */
export interface GitPathCommit extends GitCommit {
  /** Repo-relative paths (of the requested ones) this commit touched. */
  files: string[];
}

/**
 * Result of `GitClient.readBlob`: the UTF-8 text, or why it was not read.
 * `binary` = a NUL byte or invalid UTF-8; `too_large` = over `maxBytes`.
 */
export type GitBlobRead =
  | { kind: 'ok'; text: string }
  | { kind: 'not_found' | 'binary' | 'too_large' };

export interface GitClient {
  clone(repo: RepoRef, url: string, opts?: CloneOptions): Promise<{ path: string }>;
  fetchPullHead(repo: RepoRef, n: number): Promise<void>;
  /**
   * Resync an already-cloned repo to the tip of `branch`: fetch from origin and
   * advance the local working tree to `origin/<branch>`. Unlike `clone`'s bare
   * `fetch` (which only moves remote-tracking refs), this moves local HEAD so a
   * subsequent index reflects the latest code. Returns the new HEAD sha.
   */
  sync(repo: RepoRef, branch: string): Promise<{ head: string }>;
  currentHead(repo: RepoRef): Promise<string>;
  diff(repo: RepoRef, base: string, head: string): Promise<UnifiedDiff>;
  /**
   * Names of files changed between two commits (`git diff --name-only base..head`).
   * Two-dot form is intentional — we want files reachable from `head` but not `base`,
   * matching the incremental indexer's "what moved since last_indexed_sha?" semantics.
   * Returns an empty array when the two refs resolve to the same commit.
   */
  diffNameOnly(repo: RepoRef, base: string, head: string): Promise<string[]>;
  blame(repo: RepoRef, path: string): Promise<BlameLine[]>;
  log(repo: RepoRef, path?: string): Promise<GitCommit[]>;
  readFile(repo: RepoRef, path: string): Promise<string>;
  /**
   * Contained read of a regular file's blob at commit `sha` (M3 spec reads).
   * `path` is repo-relative; absolute paths, `..`, NUL, a leading `-`, any
   * `.git` segment, symlinks / submodules and blobs over `maxBytes` (default
   * 64 KB) are refused. Returns `null` on ANY refusal or failure; never throws.
   */
  showFile(repo: RepoRef, sha: string, path: string, opts?: { maxBytes?: number }): Promise<string | null>;
  /**
   * Commits on `ref` (tried as `origin/<ref>`, then `<ref>`) that touched any of
   * `paths`, newest first, at most `limit`, each with the touched paths
   * (NUL-separated `git log -z --name-only`, so non-ASCII paths come back
   * unquoted). A ref that is not a plain branch name (leading `-`, `..`,
   * whitespace / control chars, > 255 chars), empty `paths`, or any git failure
   * returns `[]`; never throws.
   */
  logPaths(repo: RepoRef, ref: string, paths: string[], limit: number): Promise<GitPathCommit[]>;
  /**
   * Every regular-blob `*.md` path tracked at commit `sha` (`ls-tree -r -z`, so
   * non-ASCII paths come back unquoted and byte-exact). Symlinks and submodules
   * are excluded. Any git failure returns `[]`; never throws.
   */
  listMarkdownFiles(repo: RepoRef, sha: string): Promise<string[]>;
  /**
   * Every regular-blob path tracked at commit `sha` (`ls-tree -r -z`, so
   * non-ASCII paths come back unquoted and byte-exact). Symlinks and submodules
   * are excluded. Any git failure returns `[]`; never throws.
   */
  listFiles(repo: RepoRef, sha: string): Promise<string[]>;
  /**
   * Commit sha at the tip of `branch` (tried as `origin/<branch>`, then
   * `<branch>`). A ref that is not a plain branch name, or a missing branch,
   * returns `null`; never throws.
   */
  resolveBranch(repo: RepoRef, branch: string): Promise<string | null>;
  /**
   * Contained read of a regular blob at commit `sha` (same path rules as
   * `showFile`). Returns `not_found` on any refusal or missing path, `too_large`
   * over `maxBytes`, `binary` for a NUL byte or invalid UTF-8; never throws.
   */
  readBlob(repo: RepoRef, sha: string, path: string, maxBytes: number): Promise<GitBlobRead>;
  clonePathFor(repo: RepoRef): string;
}

// ---------- CodeIndex (ripgrep + tree-sitter) ----------
export interface CodeMatch {
  path: string;
  line: number;
  text: string;
}

export interface CodeSymbol {
  path: string;
  name: string;
  kind: string;
  line: number;
}

export interface CodeReference {
  fromPath: string;
  toSymbol: string;
  line: number;
}

export interface CodeIndex {
  grep(repo: RepoRef, pattern: string): Promise<CodeMatch[]>;
  symbols(repo: RepoRef): Promise<CodeSymbol[]>;
  references(repo: RepoRef, symbol: string): Promise<CodeReference[]>;
}

// ---------- Auth (pluggable; MVP = LocalNoAuthProvider) ----------
export interface AuthUser {
  id: string;
  email: string;
  name: string;
}

export interface AuthWorkspace {
  id: string;
  name: string;
}

export interface AuthProvider {
  currentUser(req: unknown): Promise<AuthUser>;
  currentWorkspace(req: unknown): Promise<AuthWorkspace>;
}

// ---------- Secrets (pluggable; MVP = LocalSecretsProvider) ----------
export type SecretKey =
  | 'OPENAI_API_KEY'
  | 'ANTHROPIC_API_KEY'
  | 'GITHUB_TOKEN'
  | 'DATABASE_URL'
  | (string & {});

export interface SecretsProvider {
  get(key: SecretKey): Promise<string | undefined>;
  /**
   * Persist a secret (BYO key entered via the UI). Optional — read-only
   * providers (e.g. the env-only MVP backend) may omit it.
   */
  set?(key: SecretKey, value: string): Promise<void>;
}

// ---------- Skill archives (M2 import: .zip read in memory, never executed) ----------
export interface SkillArchiveEntry {
  /** Path inside the archive, `/`-separated. */
  path: string;
  /** Declared uncompressed size in bytes (from the zip directory). */
  size: number;
}

export interface SkillArchiveReader {
  /** List file entries WITHOUT inflating any of them. Throws on a malformed archive. */
  listEntries(archive: Uint8Array): SkillArchiveEntry[];
  /**
   * Inflate exactly one entry and decode it as UTF-8. Throws when it is missing,
   * larger than `maxBytes`, or not valid UTF-8. No other entry is inflated.
   */
  readText(archive: Uint8Array, path: string, maxBytes: number): string;
}
