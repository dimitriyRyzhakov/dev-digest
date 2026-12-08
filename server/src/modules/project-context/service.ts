import {
  renderProjectDocBlock,
  type ProjectDoc as PromptProjectDoc,
} from '@devdigest/reviewer-core';
import type {
  AgentProjectContext,
  ContextAttachmentsInput,
  GitBlobRead,
  ProjectContextEntry,
  ProjectContextUnavailable,
  ProjectDoc,
  ProjectDocList,
  ProjectDocPreview,
  RepoRef,
  SkillProjectContext,
} from '@devdigest/shared';
import { AppError, ExternalServiceError, NotFoundError, ValidationError } from '../../platform/errors.js';
import { MAX_DOC_BYTES, MAX_DOCS, SCAN_READ_CONCURRENCY } from './constants.js';
import {
  categoryOf,
  changedDocPaths,
  planProjectContext,
  sortPathsBytewise,
  truncateDoc,
  type DocInfo,
  type DocSource,
} from './domain.js';
import type {
  AttachmentOwner,
  ContextRepo,
  ProjectContextDeps,
  ProjectContextLog,
  StoredScan,
} from './ports.js';

/** Input of `resolveForRun` (port-typed: no DB rows). */
export interface ProjectContextRunInput {
  agentId: string;
  agentName: string;
  repo: { id: string; owner: string; name: string; clonePath: string | null };
  /** The PR's base branch name. */
  base: string;
  /** Skills the run sends, in link order. */
  sentSkills: AttachmentOwner[];
  /** The PR's raw unified diff (only its headers are read). */
  rawDiff: string;
}

/** What a run gets: the engine's docs, the trace entries, and why nothing was built. */
export interface ResolvedProjectContext {
  docs: PromptProjectDoc[];
  entries: ProjectContextEntry[];
  unavailable: ProjectContextUnavailable | null;
}

/** How many paths a validation error names. */
const MAX_PATHS_IN_ERROR = 10;

/** Map `items` with at most `limit` promises in flight, keeping order. */
async function mapPool<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

function repoRef(repo: { owner: string; name: string }): RepoRef {
  return { owner: repo.owner, name: repo.name };
}

/** Doc infos from a stored scan (tokens counted at scan time on the block text). */
function infoFromScan(scan: StoredScan | undefined): Map<string, DocInfo> {
  const info = new Map<string, DocInfo>();
  for (const d of scan?.docs ?? []) {
    info.set(
      d.path,
      d.unreadable ? { kind: d.unreadable } : { kind: 'ok', tokens: d.tokens ?? 0, truncated: d.truncated },
    );
  }
  return info;
}

/**
 * Project context use cases (M5): scan a repo's tracked `*.md` docs, preview
 * one, attach docs per repo to agents and skills, and resolve the docs a review
 * run sends. Git work never runs inside a DB transaction; a scan is stored only
 * after the sync succeeded, so a failed Refresh keeps the previous scan.
 */
export class ProjectContextService {
  constructor(private deps: ProjectContextDeps) {}

  // ------------------------------------------------------------------ docs

  async list(workspaceId: string, repoId: string): Promise<ProjectDocList> {
    const repo = await this.repoOrThrow(workspaceId, repoId);
    return this.listFor(repo);
  }

  /** AC-1 / AC-8 / AC-9 — sync the clone to the default branch, then rescan. */
  async refresh(workspaceId: string, repoId: string): Promise<ProjectDocList> {
    const repo = await this.repoOrThrow(workspaceId, repoId);
    if (!repo.clonePath) return this.listFor(repo);
    let head: string;
    try {
      ({ head } = await this.deps.git.sync(repoRef(repo), repo.defaultBranch));
    } catch (err) {
      throw new ExternalServiceError(`Could not sync the repo with GitHub: ${(err as Error).message}`);
    }
    const all = sortPathsBytewise(await this.deps.git.listMarkdownFiles(repoRef(repo), head));
    const kept = all.slice(0, MAX_DOCS);
    const docs = await mapPool(kept, SCAN_READ_CONCURRENCY, async (path): Promise<ProjectDoc> => {
      const read = await this.deps.git.readBlob(repoRef(repo), head, path, MAX_DOC_BYTES);
      return this.scanDoc(path, read);
    });
    await this.deps.scans.saveScan(workspaceId, repo.id, { commitSha: head, totalFound: all.length, docs });
    return this.listFor(repo);
  }

  /** AC-5 — the doc's text at the scanned commit; only paths in the scan. */
  async preview(workspaceId: string, repoId: string, path: string): Promise<ProjectDocPreview> {
    const repo = await this.repoOrThrow(workspaceId, repoId);
    const scan = await this.deps.scans.getScan(repo.id);
    if (!repo.clonePath || !scan || !scan.docs.some((d) => d.path === path)) {
      throw new NotFoundError('Doc not found in the last scan');
    }
    const read = await this.deps.git.readBlob(repoRef(repo), scan.commitSha, path, MAX_DOC_BYTES);
    if (read.kind === 'ok') return { path, commit_sha: scan.commitSha, text: read.text };
    if (read.kind === 'not_found') throw new NotFoundError('Doc not found at the scanned commit');
    throw new AppError(
      'doc_unreadable',
      read.kind === 'binary' ? 'The doc is not UTF-8 text' : 'The doc is larger than 64 KB',
      422,
    );
  }

  // ------------------------------------------------------------ attachments

  async getAgent(workspaceId: string, agentId: string, repoId: string): Promise<AgentProjectContext> {
    const agent = await this.agentOrThrow(workspaceId, agentId);
    const repo = await this.repoOrThrow(workspaceId, repoId);
    return this.agentContext(agent, repo.id);
  }

  /** AC-10 / AC-12 — store the ordered list; reject paths added outside the scan. */
  async saveAgent(workspaceId: string, agentId: string, input: ContextAttachmentsInput): Promise<AgentProjectContext> {
    const agent = await this.agentOrThrow(workspaceId, agentId);
    const repo = await this.repoOrThrow(workspaceId, input.repo_id);
    const current = await this.deps.attachments.agentPaths(agent.id, repo.id);
    await this.assertAddedInScan(repo.id, current, input.paths);
    await this.deps.attachments.saveAgentPaths(agent.id, repo.id, input.paths);
    return this.agentContext(agent, repo.id);
  }

  async getSkill(workspaceId: string, skillId: string, repoId: string): Promise<SkillProjectContext> {
    const skill = await this.skillOrThrow(workspaceId, skillId);
    const repo = await this.repoOrThrow(workspaceId, repoId);
    return this.skillContext(skill, repo.id);
  }

  /** AC-11 / AC-12 — same rules as `saveAgent`, for a skill. */
  async saveSkill(workspaceId: string, skillId: string, input: ContextAttachmentsInput): Promise<SkillProjectContext> {
    const skill = await this.skillOrThrow(workspaceId, skillId);
    const repo = await this.repoOrThrow(workspaceId, input.repo_id);
    const current = (await this.deps.attachments.skillPaths([skill.id], repo.id)).get(skill.id) ?? [];
    await this.assertAddedInScan(repo.id, current, input.paths);
    await this.deps.attachments.saveSkillPaths(skill.id, repo.id, input.paths);
    return this.skillContext(skill, repo.id);
  }

  // -------------------------------------------------------------- run time

  /**
   * AC-14..22 — the docs a review run sends: the agent's docs, then each sent
   * skill's, deduped, read from the tip of the PR's BASE branch (never the
   * head or the working tree), truncated and budgeted. Logs skips, the
   * unavailable reason and a warning per attached doc the PR diff touches.
   * Nothing attached → no git work and an empty result (AC-24).
   */
  async resolveForRun(input: ProjectContextRunInput, log: ProjectContextLog): Promise<ResolvedProjectContext> {
    const sources = await this.runSources(input);
    return this.resolveSources(sources, input.repo, input.base, input.rawDiff, log);
  }

  /**
   * PR Brief (M5) — the docs attached to ANY agent of the repo, deduped by path
   * (first agent by name wins), read from the tip of the PR's base branch with
   * the same truncation and block budget as a review run. Nothing attached →
   * no git work and an empty result.
   */
  async resolveRepoDocs(
    input: { repo: ProjectContextRunInput['repo']; base: string },
    log: ProjectContextLog,
  ): Promise<ResolvedProjectContext> {
    const agents = await this.deps.attachments.agentsWithPaths(input.repo.id);
    const sources: DocSource[] = agents.map((a) => ({ kind: 'agent', name: a.name, paths: a.paths }));
    return this.resolveSources(sources, input.repo, input.base, null, log);
  }

  /**
   * Read + plan the attached docs of `sources` at the base-branch tip. `rawDiff`
   * (review runs only) adds a warning per attached doc the PR changes.
   */
  private async resolveSources(
    sources: DocSource[],
    repo: ProjectContextRunInput['repo'],
    base: string,
    rawDiff: string | null,
    log: ProjectContextLog,
  ): Promise<ResolvedProjectContext> {
    const none: ResolvedProjectContext = { docs: [], entries: [], unavailable: null };
    const attached = new Set(sources.flatMap((s) => s.paths));
    if (attached.size === 0) return none;

    if (!repo.clonePath) {
      log.info('Project context: the repo has no clone — reviewing without attached docs');
      return { ...none, unavailable: 'no_clone' };
    }
    const ref = repoRef(repo);
    const sha = await this.deps.git.resolveBranch(ref, base);
    if (!sha) {
      log.info(`Project context: the clone has no base branch "${base}" — reviewing without attached docs`);
      return { ...none, unavailable: 'no_base_branch' };
    }

    const paths = [...attached];
    const texts = new Map<string, string>();
    const info = new Map<string, DocInfo>();
    await mapPool(paths, SCAN_READ_CONCURRENCY, async (path) => {
      const read = await this.deps.git.readBlob(ref, sha, path, MAX_DOC_BYTES);
      if (read.kind !== 'ok') {
        info.set(path, { kind: read.kind });
        return;
      }
      const doc = truncateDoc(read.text, (s) => this.deps.tokens.count(s), (text) => renderProjectDocBlock({ path, text }));
      texts.set(path, doc.text);
      info.set(path, { kind: 'ok', tokens: doc.tokens, truncated: doc.truncated });
    });

    const plan = planProjectContext(sources, info, sha);
    for (const e of plan.entries) {
      if (e.status === 'skipped') log.info(`Project context: skipped ${e.path} (${e.skip_reason})`);
      else if (e.truncated) log.info(`Project context: ${e.path} truncated to fit the per-doc limit`);
    }
    if (rawDiff !== null) {
      const changed = changedDocPaths(rawDiff);
      for (const path of paths) {
        if (changed.has(path)) {
          log.info(`Warning: this PR changes attached doc ${path} — the base-branch version was sent`);
        }
      }
    }
    log.info(
      `Project context: ${plan.sent.length} of ${plan.entries.length} attached doc(s) sent · ~${plan.totalTokens} token(s)`,
    );
    return {
      docs: plan.sent.map((path) => ({ path, text: texts.get(path)! })),
      entries: plan.entries,
      unavailable: null,
    };
  }

  // -------------------------------------------------------------- internals

  private async runSources(input: ProjectContextRunInput): Promise<DocSource[]> {
    const own = await this.deps.attachments.agentPaths(input.agentId, input.repo.id);
    const bySkill = await this.deps.attachments.skillPaths(
      input.sentSkills.map((s) => s.id),
      input.repo.id,
    );
    return [
      { kind: 'agent', name: input.agentName, paths: own },
      ...input.sentSkills.map((s) => ({ kind: 'skill' as const, name: s.name, paths: bySkill.get(s.id) ?? [] })),
    ];
  }

  private scanDoc(path: string, read: GitBlobRead): ProjectDoc {
    const base = { path, category: categoryOf(path) };
    if (read.kind !== 'ok') {
      return { ...base, size_bytes: 0, tokens: null, truncated: false, unreadable: read.kind };
    }
    const doc = truncateDoc(read.text, (s) => this.deps.tokens.count(s), (text) => renderProjectDocBlock({ path, text }));
    return {
      ...base,
      size_bytes: Buffer.byteLength(read.text, 'utf8'),
      tokens: doc.tokens,
      truncated: doc.truncated,
      unreadable: null,
    };
  }

  private async listFor(repo: ContextRepo): Promise<ProjectDocList> {
    const empty = { commit_sha: null, scanned_at: null, total_found: 0, docs: [], used_by: {} };
    if (!repo.clonePath) return { state: 'not_cloned', ...empty };
    const scan = await this.deps.scans.getScan(repo.id);
    if (!scan) return { state: 'never_scanned', ...empty };
    const counts = await this.deps.scans.usedBy(repo.id);
    const used_by: ProjectDocList['used_by'] = {};
    for (const d of scan.docs) used_by[d.path] = counts[d.path] ?? { agents: 0, skills: 0 };
    return {
      state: 'ok',
      commit_sha: scan.commitSha,
      scanned_at: scan.scannedAt,
      total_found: scan.totalFound,
      docs: scan.docs,
      used_by,
    };
  }

  private async agentContext(agent: AttachmentOwner, repoId: string): Promise<AgentProjectContext> {
    const [attached, skills, scan] = await Promise.all([
      this.deps.attachments.agentPaths(agent.id, repoId),
      this.deps.skills.sentSkills(agent.id),
      this.deps.scans.getScan(repoId),
    ]);
    const bySkill = await this.deps.attachments.skillPaths(
      skills.map((s) => s.id),
      repoId,
    );
    const sources: DocSource[] = [
      { kind: 'agent', name: agent.name, paths: attached },
      ...skills.map((s) => ({ kind: 'skill' as const, name: s.name, paths: bySkill.get(s.id) ?? [] })),
    ];
    const plan = planProjectContext(sources, infoFromScan(scan), scan?.commitSha ?? null);
    return {
      attached,
      inherited: skills.flatMap((s) =>
        (bySkill.get(s.id) ?? []).map((path) => ({ path, skill_id: s.id, skill_name: s.name })),
      ),
      plan: plan.entries,
      total_tokens: plan.totalTokens,
      missing: this.missingFrom(scan, attached),
    };
  }

  private async skillContext(skill: AttachmentOwner, repoId: string): Promise<SkillProjectContext> {
    const [bySkill, scan] = await Promise.all([
      this.deps.attachments.skillPaths([skill.id], repoId),
      this.deps.scans.getScan(repoId),
    ]);
    const attached = bySkill.get(skill.id) ?? [];
    const plan = planProjectContext(
      [{ kind: 'skill', name: skill.name, paths: attached }],
      infoFromScan(scan),
      scan?.commitSha ?? null,
    );
    return {
      attached,
      plan: plan.entries,
      total_tokens: plan.totalTokens,
      missing: this.missingFrom(scan, attached),
    };
  }

  private missingFrom(scan: StoredScan | undefined, attached: string[]): string[] {
    const inScan = new Set((scan?.docs ?? []).map((d) => d.path));
    return attached.filter((p) => !inScan.has(p));
  }

  /** AC-12 — every path ADDED by this save must be in the last scan; kept ones stay valid. */
  private async assertAddedInScan(repoId: string, current: string[], next: string[]): Promise<void> {
    const kept = new Set(current);
    const added = next.filter((p) => !kept.has(p));
    if (added.length === 0) return;
    const scan = await this.deps.scans.getScan(repoId);
    const inScan = new Set((scan?.docs ?? []).map((d) => d.path));
    const unknown = added.filter((p) => !inScan.has(p));
    if (unknown.length > 0) {
      throw new ValidationError('Some paths are not in the repo’s last doc scan', {
        paths: unknown.slice(0, MAX_PATHS_IN_ERROR),
      });
    }
  }

  private async repoOrThrow(workspaceId: string, repoId: string): Promise<ContextRepo> {
    const repo = await this.deps.scans.getRepo(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repo not found');
    return repo;
  }

  private async agentOrThrow(workspaceId: string, agentId: string): Promise<AttachmentOwner> {
    const agent = await this.deps.attachments.getAgent(workspaceId, agentId);
    if (!agent) throw new NotFoundError('Agent not found');
    return agent;
  }

  private async skillOrThrow(workspaceId: string, skillId: string): Promise<AttachmentOwner> {
    const skill = await this.deps.attachments.getSkill(workspaceId, skillId);
    if (!skill) throw new NotFoundError('Skill not found');
    return skill;
  }
}
