import type { GitClient, ProjectDoc, ProjectDocUsedBy } from '@devdigest/shared';

/**
 * Ports of the project-context use cases (M5). The repository implements the
 * stores; git, the tokenizer and the agent → sent-skills lookup are wired in
 * platform/container.ts. No row types cross these ports.
 */

/** The repo fields the use cases need. */
export interface ContextRepo {
  id: string;
  owner: string;
  name: string;
  defaultBranch: string;
  /** Null until the repo has been cloned. */
  clonePath: string | null;
}

/** The last doc scan of a repo (one row per repo). */
export interface StoredScan {
  commitSha: string;
  /** ISO timestamp. */
  scannedAt: string;
  totalFound: number;
  /** Sorted by path (bytes), ≤ MAX_DOCS. */
  docs: ProjectDoc[];
}

export interface DocScanStore {
  /** The repo when it belongs to the workspace, else undefined. */
  getRepo(workspaceId: string, repoId: string): Promise<ContextRepo | undefined>;
  getScan(repoId: string): Promise<StoredScan | undefined>;
  /** Insert or replace the repo's scan. */
  saveScan(
    workspaceId: string,
    repoId: string,
    scan: { commitSha: string; totalFound: number; docs: ProjectDoc[] },
  ): Promise<StoredScan>;
  /** Agents / skills attaching each path in this repo (paths with no attachment are absent). */
  usedBy(repoId: string): Promise<Record<string, ProjectDocUsedBy>>;
}

/** An agent or a skill that owns attachments. */
export interface AttachmentOwner {
  id: string;
  name: string;
}

export interface AttachmentStore {
  /** The agent when it belongs to the workspace, else undefined. */
  getAgent(workspaceId: string, agentId: string): Promise<AttachmentOwner | undefined>;
  /** The skill when it belongs to the workspace, else undefined. */
  getSkill(workspaceId: string, skillId: string): Promise<AttachmentOwner | undefined>;
  /** The agent's attached paths for the repo, in order. */
  agentPaths(agentId: string, repoId: string): Promise<string[]>;
  /** Each skill's attached paths for the repo, in order (skills without any are absent). */
  skillPaths(skillIds: string[], repoId: string): Promise<Map<string, string[]>>;
  /**
   * Every agent with at least one doc attached for the repo, by agent name then
   * id, each with its paths in order (PR Brief reads the docs of all agents).
   */
  agentsWithPaths(repoId: string): Promise<Array<AttachmentOwner & { paths: string[] }>>;
  /** Replace the agent's list for the repo (one transaction; order = array order). */
  saveAgentPaths(agentId: string, repoId: string, paths: string[]): Promise<void>;
  /** Replace the skill's list for the repo (one transaction; order = array order). */
  saveSkillPaths(skillId: string, repoId: string, paths: string[]): Promise<void>;
}

/** The git operations project context uses (a narrow view of `GitClient`). */
export type DocGit = Pick<GitClient, 'sync' | 'listMarkdownFiles' | 'resolveBranch' | 'readBlob'>;

/** Token counter — the same one the run trace uses for skill blocks. */
export interface TokenCounter {
  count(text: string): number;
}

/** The skills a run of this agent sends: linked, link enabled, skill enabled, in link order. */
export interface SentSkillLookup {
  sentSkills(agentId: string): Promise<AttachmentOwner[]>;
}

/** Run log surface (the per-run RunLogger). */
export interface ProjectContextLog {
  info(msg: string): void;
  error(msg: string): void;
}

export interface ProjectContextDeps {
  scans: DocScanStore;
  attachments: AttachmentStore;
  git: DocGit;
  tokens: TokenCounter;
  skills: SentSkillLookup;
}
