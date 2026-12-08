import type {
  BlastRadius,
  FeatureModelChoice,
  LLMProvider,
  PrBrief,
  PrIntentRecord,
  Provider,
  SmartDiff,
  UnifiedDiff,
} from '@devdigest/shared';

/**
 * Ports of the PR Brief use cases (M5). The repository implements
 * `BriefStore`; intent, blast, smart diff, linked issues and attached specs
 * are other modules' services, wired as narrow functions in
 * platform/container.ts. No row types cross these ports.
 */

export interface BriefPull {
  id: string;
  number: number;
  title: string;
  body: string | null;
  headSha: string;
  /** Base branch name. */
  base: string;
}

export interface BriefRepo {
  id: string;
  owner: string;
  name: string;
  fullName: string;
  clonePath: string | null;
}

export interface BriefPullContext {
  pull: BriefPull;
  repo: BriefRepo;
  files: { path: string; additions: number; deletions: number }[];
}

export interface BriefStore {
  /** The PR + repo + changed files when the PR belongs to the workspace, else undefined. */
  getPullContext(workspaceId: string, prId: string): Promise<BriefPullContext | undefined>;
  /** The stored brief; undefined when none, or when the jsonb no longer parses. */
  get(prId: string): Promise<PrBrief | undefined>;
  /** Insert or replace the PR's brief. */
  save(prId: string, brief: PrBrief): Promise<void>;
}

/** Request log surface (pino-style; built from the request logger in routes.ts). */
export interface BriefLog {
  info(fields: Record<string, unknown>, msg: string): void;
  warn(fields: Record<string, unknown>, msg: string): void;
}

/** A same-repo issue referenced by the PR body (intent parsing rules). */
export interface BriefIssue {
  number: number;
  title: string;
  body: string;
}

export interface TokenCounter {
  count(text: string): number;
}

export interface BriefDeps {
  store: BriefStore;
  /** The stored intent (`IntentService.get`), null when none. */
  intent: (workspaceId: string, prId: string) => Promise<PrIntentRecord | null>;
  /** Blast radius (`BlastService.getBlast`); may throw → `blast_unavailable`. */
  blast: (workspaceId: string, prId: string, log: BriefLog) => Promise<BlastRadius>;
  /** Smart Diff role groups (`SmartDiffService.get`). */
  smartDiff: (workspaceId: string, prId: string) => Promise<SmartDiff>;
  /** The PR diff — only hunk ranges are used (AC-11), never sent to the model. */
  hunks: (ctx: BriefPullContext) => Promise<UnifiedDiff>;
  /** Linked same-repo issues (`IntentService.linkedIssues`). */
  issues: (repo: BriefRepo, pull: BriefPull, log: BriefLog) => Promise<BriefIssue[]>;
  /** Docs attached to any agent of the repo, at the base branch (`ProjectContextService.resolveRepoDocs`). */
  specs: (repo: BriefRepo, base: string, log: BriefLog) => Promise<{ path: string; text: string }[]>;
  tokens: TokenCounter;
  /** The workspace's `risk_brief` feature model, else the registry default (AC-31). */
  resolveModel: (workspaceId: string) => Promise<FeatureModelChoice>;
  llm: (provider: Provider) => Promise<LLMProvider>;
  /** `brief.system.md`. */
  systemPrompt: () => Promise<string>;
  /** Untrusted-delimiter wrapper (platform/prompt.ts#wrapUntrusted). */
  wrap: (label: string, content: string) => string;
  /** Model call timeout (BRIEF_LIMITS.timeoutMs in production). */
  timeoutMs: number;
  /** Clock (tests). */
  now?: () => Date;
}
