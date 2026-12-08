/**
 * M5 onboarding tour limits (spec NFR-2 + plan Decisions). Named values, one place.
 */
export const ONBOARDING_LIMITS = {
  /** Per key file cap; a bigger file is cut and ends with `TRUNCATION_MARKER` (AC-16). */
  keyFileBytes: 16 * 1024,
  /** Per top-ranked-file excerpt cap (same marker). */
  excerptBytes: 8 * 1024,
  /** Blob read cap; a key file over it is skipped and counted as dropped (AC-16). */
  readCapBytes: 1024 * 1024,
  /** Model input budget: system + user message (AC-17, SC-3). */
  inputTokens: 30_000,
  /** Stored caps (AC-25). */
  criticalPaths: 5,
  readingSteps: 8,
  runSteps: 8,
  firstTasks: 3,
  /** Key files sent at most (Decision Q2). */
  maxKeyFiles: 20,
  /** Manifests / compose / `.env.example` at most this many path segments deep (Decision Q2). */
  manifestDepth: 2,
  /** Top-ranked files sent as excerpts (dropped lowest rank first when over budget). */
  excerptFiles: 8,
  /** Reading-path candidates listed in the facts. */
  rankedFacts: 20,
  /** Critical chains listed in the facts. */
  criticalChains: 5,
  /** Files with HTTP routes listed in the facts, and routes per file. */
  endpointFiles: 40,
  endpointsPerFile: 10,
  /** Top-level folders listed in the facts. */
  topLevelFolders: 40,
  /** Make targets / compose services / scripts kept per file. */
  namesPerFile: 50,
  /** Line cap for the hand-written Makefile / compose / Mermaid line parsers (ReDoS). */
  maxLineChars: 500,
  /** Bounds on model strings (clipped, not rejected). */
  proseChars: 8_000,
  reasonChars: 300,
  titleChars: 160,
  textAlternativeChars: 1_500,
  pathChars: 512,
  commandChars: 300,
  /** Mermaid source over this is rejected (AC-26). */
  mermaidChars: 4_000,
  mermaidLines: 80,
  mermaidLabelChars: 120,
  /** Failure reason stored / shown. */
  errorChars: 300,
  /** One model call; below the JobRunner's 120 s handler timeout (platform/jobs.ts). */
  modelTimeoutMs: 100_000,
  /** A queued / running generation job older than this no longer blocks a new one (AC-2). */
  staleJobMs: 10 * 60 * 1000,
} as const;

/** Background job kind (JobRunner). */
export const ONBOARDING_JOB_KIND = 'onboarding-generate';

/** Last line of a key file / excerpt cut to its byte cap (AC-16). */
export const TRUNCATION_MARKER = '[truncated: this file was cut to its size limit]';
