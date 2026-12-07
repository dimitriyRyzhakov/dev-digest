/**
 * M5 PR Brief limits (spec AC-6..AC-8, AC-30, NFR-1 + plan Decisions). Named values, one place.
 */
export const BRIEF_LIMITS = {
  /** Stored caps (AC-6 .. AC-8; D3) — model text is clipped, never rejected. */
  summaryChars: 600,
  risks: 6,
  focus: 5,
  titleChars: 80,
  reasonChars: 200,
  explanationChars: 400,
  /** Model input budget: system + user message, server tokenizer (NFR-1, AC-30). */
  inputTokens: 8_000,
  /** Per-input caps applied before the budget (untrusted text is clipped first). */
  prTitleChars: 300,
  descriptionChars: 4_000,
  issueTitleChars: 200,
  issueBodyChars: 2_000,
  issues: 3,
  specChars: 4_000,
  specs: 6,
  intentChars: 1_000,
  scopeItems: 8,
  scopeItemChars: 200,
  riskAreaLabels: 6,
  blastSummaryChars: 600,
  symbols: 30,
  callers: 40,
  nameChars: 160,
  pathChars: 512,
  /** Per-file stats sent at most (a huge PR keeps the first N, sorted by size). */
  files: 150,
  /** Synchronous model call; the POST holds the request for at most this long. */
  timeoutMs: 60_000,
} as const;
