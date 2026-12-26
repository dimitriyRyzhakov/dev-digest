import {
  CiResultArtifact,
  type CiExport,
  type CiExportInput,
  type CiFile,
  type CiImportResult,
  type CiInstallation,
  type CiRun,
  type CiTargetCheck,
  type GhWorkflowRun,
  type GitHubClient,
} from '@devdigest/shared';
import {
  AppError,
  ConfigError,
  ConflictError,
  ExternalServiceError,
  NotFoundError,
  ValidationError,
} from '../../platform/errors.js';
import {
  AGENTS_DIR,
  EXPORT_BRANCH,
  EXPORT_TITLE,
  IMPORT_WINDOW_MS,
  RESULT_ARTIFACT,
  RESULT_FILE,
  RESULT_MAX_BYTES,
  WORKFLOW_FILE,
} from './constants.js';
import {
  buildFiles,
  buildWorkflow,
  foreignManifest,
  manifestFileFor,
  type CiAgent,
} from './domain.js';
import type { CiDeps, CiInstallTarget, CiRepo, CiRunFilter } from './ports.js';

/** What GitHub says about the export right now. */
interface RemoteState {
  defaultBranch: string;
  /** Manifest file names on the default branch. */
  onDefault: string[];
  openPr: { url: string } | null;
  /** Manifest file names on the export branch; empty when no PR is open. */
  inPr: string[];
}

/**
 * Export to CI (M6): generate the files, install them through a PR or a zip,
 * and import the finished GitHub Actions runs. Makes no LLM call.
 */
export class CiService {
  constructor(private deps: CiDeps) {}

  /** Is the repository free for this agent (one agent per repository)? */
  async checkTarget(workspaceId: string, agentId: string, repoName: string): Promise<CiTargetCheck> {
    const agent = await this.agent(workspaceId, agentId);
    const repo = await this.repo(workspaceId, repoName);
    const ownFile = await this.manifestFile(workspaceId, agent, repo);
    const gh = await this.deps.github();
    const remote = await onGitHub(() => remoteState(gh, repo));
    return { blocked_by: blockedBy(remote, ownFile) };
  }

  async export(workspaceId: string, agentId: string, input: CiExportInput): Promise<CiExport> {
    const agent = await this.agent(workspaceId, agentId);
    const repo = await this.repo(workspaceId, input.repo);
    const manifestFile = await this.manifestFile(workspaceId, agent, repo);
    const runner = await this.deps.readBundle();
    if (runner === null) {
      throw new ConfigError(
        'The CI runner bundle agent-runner/dist/index.js is missing. Build it with: cd agent-runner && pnpm install && pnpm build',
      );
    }
    const files = buildFiles({
      agent,
      manifestFile,
      skills: await this.deps.agents.activeSkills(agent.id),
      runner,
      workflow:
        input.workflow ?? buildWorkflow({ triggers: input.triggers, postAs: input.post_as }),
    });

    if (input.action === 'files') return { files, pr_url: null, zip_base64: null };
    if (input.action === 'zip') {
      return { files, pr_url: null, zip_base64: Buffer.from(this.deps.zip(files)).toString('base64') };
    }
    const prUrl = await this.openPr(workspaceId, agent, repo, manifestFile, files);
    return { files, pr_url: prUrl, zip_base64: null };
  }

  async installations(workspaceId: string, agentId: string): Promise<CiInstallation[]> {
    await this.agent(workspaceId, agentId);
    return this.deps.store.listForAgent(workspaceId, agentId);
  }

  async runs(workspaceId: string, filter: CiRunFilter): Promise<CiRun[]> {
    return this.deps.store.listRuns(workspaceId, filter);
  }

  /** Refresh every installation and import its finished runs from GitHub. */
  async import(workspaceId: string): Promise<CiImportResult> {
    const installations = await this.deps.store.listForImport(workspaceId);
    if (installations.length === 0) return { failures: [] };
    const gh = await this.deps.github();
    const failures = await Promise.all(
      installations.map(async (installation) => {
        try {
          await this.importRepo(workspaceId, gh, installation);
          return null;
        } catch (err) {
          // Only a GitHub failure is per repository; anything else is a bug.
          if (!(err instanceof ExternalServiceError)) throw err;
          return { repo: installation.repo.fullName, message: err.message };
        }
      }),
    );
    return { failures: failures.filter((f) => f !== null) };
  }

  private async openPr(
    workspaceId: string,
    agent: CiAgent,
    repo: CiRepo,
    manifestFile: string,
    files: CiFile[],
  ): Promise<string> {
    if (agent.provider !== 'openrouter') {
      throw new ValidationError(
        `CI reviews run on OpenRouter only, but this agent uses ${agent.provider}. Change its provider first.`,
      );
    }
    const gh = await this.deps.github();
    const remote = await onGitHub(() => remoteState(gh, repo));
    if (remote.defaultBranch === EXPORT_BRANCH) {
      throw new ValidationError(
        `The default branch of ${repo.fullName} is ${EXPORT_BRANCH}; DevDigest never commits to a default branch.`,
      );
    }
    const other = blockedBy(remote, manifestFile);
    if (other) {
      throw new ConflictError(
        `${repo.fullName} already has another agent (${AGENTS_DIR}/${other}). A repository holds one agent; remove its files by hand first.`,
      );
    }

    const pr = await onGitHub(async () => {
      await gh.commitFiles(repo, {
        branch: EXPORT_BRANCH,
        base: remote.defaultBranch,
        message: EXPORT_TITLE,
        files: files.map(({ path, contents }) => ({ path, contents })),
        // No open PR: whatever is left on the branch is from an old export.
        reset: remote.openPr === null,
      });
      return (
        remote.openPr ??
        (await gh.openPullRequest(repo, {
          title: EXPORT_TITLE,
          head: EXPORT_BRANCH,
          base: remote.defaultBranch,
          body: PR_BODY,
        }))
      );
    });
    await this.deps.store.saveInstallation(workspaceId, {
      agentId: agent.id,
      repo: repo.fullName,
      agentVersion: agent.version,
      manifestFile,
      state: remote.onDefault.includes(manifestFile) ? 'active' : 'pr_open',
      prUrl: pr.url,
    });
    return pr.url;
  }

  private async importRepo(
    workspaceId: string,
    gh: GitHubClient,
    installation: CiInstallTarget,
  ): Promise<void> {
    const { repo, manifestFile } = installation;
    const remote = await onGitHub(() => remoteState(gh, repo));
    const state = remote.onDefault.includes(manifestFile)
      ? 'active'
      : remote.inPr.includes(manifestFile)
        ? 'pr_open'
        : 'removed';
    await this.deps.store.setState(installation.id, state, remote.openPr?.url ?? null);

    const now = this.deps.now?.() ?? new Date();
    const since = new Date(
      Math.max(installation.installedAt.getTime(), now.getTime() - IMPORT_WINDOW_MS),
    );
    const runs = await onGitHub(() => gh.listWorkflowRuns(repo, WORKFLOW_FILE, since.toISOString()));
    const known = await this.deps.store.knownRuns(workspaceId, repo.fullName);
    for (const run of runs) {
      if (run.conclusion === 'skipped' || run.head_branch === EXPORT_BRANCH) continue;
      // A fork's author controls the workflow it ran, so its result can be forged.
      if (run.from_fork) continue;
      if (run.attempt <= (known.get(run.id) ?? 0)) continue;
      const result = await this.readResult(gh, repo, run);
      await this.deps.store.upsertRun(workspaceId, {
        runId: run.id,
        attempt: run.attempt,
        agentId: installation.agentId,
        repo: repo.fullName,
        prNumber: run.pr_number,
        status: result ? 'succeeded' : 'failed',
        verdict: result?.verdict ?? null,
        findingsCount: result?.findings_count ?? null,
        costUsd: result?.cost_usd ?? null,
        durationMs: result?.duration_ms ?? null,
        ranAt: new Date(run.started_at ?? run.created_at),
        url: run.html_url,
      });
    }
  }

  /** The run's result file, or null when it is missing, too large or invalid. */
  private async readResult(
    gh: GitHubClient,
    repo: CiRepo,
    run: GhWorkflowRun,
  ): Promise<CiResultArtifact | null> {
    const archive = await onGitHub(() =>
      gh.downloadRunArtifact(repo, run.id, {
        name: RESULT_ARTIFACT,
        // A re-run keeps the older attempt's artifact until it uploads its own.
        notBefore: run.started_at ?? run.created_at,
        maxBytes: RESULT_MAX_BYTES,
      }),
    );
    if (!archive) return null;
    try {
      const text = this.deps.readZipText(archive, RESULT_FILE, RESULT_MAX_BYTES);
      return CiResultArtifact.safeParse(JSON.parse(text)).data ?? null;
    } catch {
      return null;
    }
  }

  private async agent(workspaceId: string, agentId: string): Promise<CiAgent> {
    const agent = await this.deps.agents.get(workspaceId, agentId);
    if (!agent) throw new NotFoundError('Agent not found');
    return agent;
  }

  private async repo(workspaceId: string, fullName: string): Promise<CiRepo> {
    const repo = await this.deps.store.findRepo(workspaceId, fullName);
    if (!repo) throw new NotFoundError('Repository is not imported in DevDigest');
    return repo;
  }

  /** An installed agent keeps its file name even after it is renamed. */
  private async manifestFile(workspaceId: string, agent: CiAgent, repo: CiRepo): Promise<string> {
    const installed = await this.deps.store.installationFor(workspaceId, repo.fullName);
    return installed?.agentId === agent.id && installed.manifestFile
      ? installed.manifestFile
      : manifestFileFor(agent);
  }
}

const PR_BODY = `This PR adds an AI review of every pull request, exported from DevDigest.

- Before merging, add \`OPENROUTER_API_KEY\` to the repository's Actions secrets.
- Reviews start after this pull request is merged; until then the check passes without a review.
- Pull requests from forks are not reviewed, and their check passes.
- To let the review block merges, make its check required in the branch protection rules.
`;

async function remoteState(gh: GitHubClient, repo: CiRepo): Promise<RemoteState> {
  const defaultBranch = await gh.getDefaultBranch(repo);
  const [onDefault, openPr] = await Promise.all([
    gh.listDir(repo, AGENTS_DIR, defaultBranch),
    gh.findOpenPr(repo, EXPORT_BRANCH),
  ]);
  const inPr = openPr ? await gh.listDir(repo, AGENTS_DIR, EXPORT_BRANCH) : [];
  return { defaultBranch, onDefault, openPr, inPr };
}

function blockedBy(remote: RemoteState, ownFile: string): string | null {
  return foreignManifest([...remote.onDefault, ...remote.inPr], ownFile);
}

/** GitHub errors reach the user with GitHub's own message (it holds no token). */
async function onGitHub<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new ExternalServiceError(`GitHub: ${err instanceof Error ? err.message : String(err)}`);
  }
}
