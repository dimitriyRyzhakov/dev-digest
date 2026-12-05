/**
 * Blast module limits (M4). Domain-level constants: `domain.ts` may import this
 * file (dependency-cruiser `domain-pure`).
 */

/** Prior-PR history (`GET /pulls/:id/history`) caps. */
export const HISTORY_LIMITS = {
  /** Changed files passed to `git log` (first N of the PR's files). */
  maxFiles: 10,
  /** Commits read from the base branch. */
  maxCommits: 50,
  /** Prior PRs returned (newest first) — also the GitHub call budget per request. */
  maxPrs: 5,
  /** `notes` length (first sentence of the PR body). */
  notesChars: 200,
  /** Untrusted PR body is clipped to this BEFORE any parsing. */
  bodyParseChars: 2_000,
  /** Untrusted commit subject is clipped to this BEFORE any regex. */
  subjectParseChars: 300,
} as const;
