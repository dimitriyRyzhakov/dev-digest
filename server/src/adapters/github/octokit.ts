import { Octokit } from 'octokit';
import type {
  GitHubClient,
  RepoRef,
  PrMeta,
  PrDetail,
  PrStatus,
  GitHubReviewPayload,
  CreateReviewCommentInput,
  PrReviewComment,
  OpenPrPayload,
  CommitFilesPayload,
  GhWorkflowRun,
  IssueMeta,
} from '@devdigest/shared';
import { ExternalServiceError } from '../../platform/errors.js';
import { withRetry, withTimeout } from '../../platform/resilience.js';

const TIMEOUT = 30_000;

/** Use after `withRetry`, which needs the original error's HTTP status. */
function rethrowExternal(err: unknown): never {
  throw new ExternalServiceError(`GitHub: ${err instanceof Error ? err.message : String(err)}`);
}

/** `fallback` when GitHub answers 404 (or 410 for an expired artifact); other errors propagate. */
async function orIfMissing<T, F>(request: Promise<T>, fallback: F): Promise<T | F> {
  try {
    return await request;
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status === 404 || status === 410) return fallback;
    throw err;
  }
}

function mapStatus(state: string, merged: boolean | undefined): PrStatus {
  if (merged) return 'merged';
  if (state === 'closed') return 'closed';
  return 'open';
}

/**
 * GitHubClient over Octokit REST — thin. PAT auth (fine-grained).
 * Reads PR list/detail/files/commits/issue; posts reviews; opens PRs.
 */
export class OctokitGitHubClient implements GitHubClient {
  private octokit: Octokit;

  constructor(token: string) {
    this.octokit = new Octokit({ auth: token });
  }

  async listPullRequests(repo: RepoRef): Promise<PrMeta[]> {
    return withRetry(() =>
      withTimeout(
        (async () => {
          // Fetch open + recently merged/closed (most-recently-updated first) so
          // the list shows which PRs are merged vs still open — not just open.
          const res = await this.octokit.rest.pulls.list({
            owner: repo.owner,
            repo: repo.name,
            state: 'all',
            sort: 'updated',
            direction: 'desc',
            per_page: 50,
          });
          return res.data.map((pr) => ({
            number: pr.number,
            title: pr.title,
            author: pr.user?.login ?? 'unknown',
            branch: pr.head.ref,
            base: pr.base.ref,
            head_sha: pr.head.sha,
            additions: 0,
            deletions: 0,
            files_count: 0, // not present on the list payload; populated by getPullRequest
            status: mapStatus(pr.state, Boolean(pr.merged_at)) as PrStatus,
            opened_at: pr.created_at,
            updated_at: pr.updated_at,
          }));
        })(),
        TIMEOUT,
      ),
    );
  }

  async getPullRequest(repo: RepoRef, n: number): Promise<PrDetail> {
    return withRetry(() =>
      withTimeout(
        (async () => {
          const { data: pr } = await this.octokit.rest.pulls.get({
            owner: repo.owner,
            repo: repo.name,
            pull_number: n,
          });
          const { data: files } = await this.octokit.rest.pulls.listFiles({
            owner: repo.owner,
            repo: repo.name,
            pull_number: n,
            per_page: 100,
          });
          const { data: commits } = await this.octokit.rest.pulls.listCommits({
            owner: repo.owner,
            repo: repo.name,
            pull_number: n,
            per_page: 100,
          });
          const linkedIssue = await this.resolveLinkedIssue(repo, pr.body ?? '');
          return {
            number: pr.number,
            title: pr.title,
            author: pr.user?.login ?? 'unknown',
            branch: pr.head.ref,
            base: pr.base.ref,
            head_sha: pr.head.sha,
            additions: pr.additions,
            deletions: pr.deletions,
            files_count: pr.changed_files,
            status: mapStatus(pr.state, Boolean(pr.merged_at)) as PrStatus,
            opened_at: pr.created_at,
            updated_at: pr.updated_at,
            merged_at: pr.merged_at,
            body: pr.body,
            files: files.map((f) => ({
              path: f.filename,
              additions: f.additions,
              deletions: f.deletions,
              patch: f.patch,
            })),
            commits: commits.map((c) => ({
              sha: c.sha,
              message: c.commit.message,
              author: c.commit.author?.name ?? c.author?.login ?? 'unknown',
              committed_at: c.commit.author?.date,
            })),
            linked_issue: linkedIssue,
          };
        })(),
        TIMEOUT,
      ),
    );
  }

  /** linked issue via regex on PR body (#123 / closes #123). */
  private async resolveLinkedIssue(repo: RepoRef, body: string): Promise<IssueMeta | undefined> {
    const m = body.match(/(?:closes|fixes|resolves)?\s*#(\d+)/i);
    if (!m?.[1]) return undefined;
    try {
      return await this.getIssue(repo, Number(m[1]));
    } catch {
      return undefined;
    }
  }

  async postReview(
    repo: RepoRef,
    n: number,
    review: GitHubReviewPayload,
  ): Promise<{ id: string }> {
    return withRetry(() =>
      withTimeout(
        (async () => {
          const res = await this.octokit.rest.pulls.createReview({
            owner: repo.owner,
            repo: repo.name,
            pull_number: n,
            body: review.body,
            event: review.event,
            comments: review.comments?.map((c) => ({
              path: c.path,
              line: c.line,
              body: c.body,
            })),
          });
          return { id: String(res.data.id) };
        })(),
        TIMEOUT,
      ),
    );
  }

  /** Shape an Octokit review-comment payload into our DTO. */
  private mapReviewComment(c: {
    id: number;
    path: string;
    line?: number | null;
    original_line?: number | null;
    side?: string | null;
    body: string;
    user: { login: string } | null;
    created_at: string;
    html_url: string;
    in_reply_to_id?: number;
  }): PrReviewComment {
    return {
      id: c.id,
      path: c.path,
      line: c.line ?? null,
      original_line: c.original_line ?? null,
      side: c.side === 'LEFT' ? 'LEFT' : 'RIGHT',
      body: c.body,
      user: c.user?.login ?? 'unknown',
      created_at: c.created_at,
      html_url: c.html_url,
      in_reply_to_id: c.in_reply_to_id ?? null,
      // GitHub drops `line` when the comment can no longer be placed on the diff.
      is_outdated: c.line == null,
    };
  }

  async listReviewComments(repo: RepoRef, n: number): Promise<PrReviewComment[]> {
    return withRetry(() =>
      withTimeout(
        (async () => {
          const res = await this.octokit.rest.pulls.listReviewComments({
            owner: repo.owner,
            repo: repo.name,
            pull_number: n,
            per_page: 100,
          });
          return res.data.map((c) => this.mapReviewComment(c));
        })(),
        TIMEOUT,
      ),
    );
  }

  async createReviewComment(
    repo: RepoRef,
    n: number,
    input: CreateReviewCommentInput,
  ): Promise<PrReviewComment> {
    return withRetry(() =>
      withTimeout(
        (async () => {
          if (input.inReplyTo != null) {
            const res = await this.octokit.rest.pulls.createReplyForReviewComment({
              owner: repo.owner,
              repo: repo.name,
              pull_number: n,
              comment_id: input.inReplyTo,
              body: input.body,
            });
            return this.mapReviewComment(res.data);
          }
          const res = await this.octokit.rest.pulls.createReviewComment({
            owner: repo.owner,
            repo: repo.name,
            pull_number: n,
            commit_id: input.commitId,
            path: input.path,
            line: input.line,
            side: input.side ?? 'RIGHT',
            body: input.body,
          });
          return this.mapReviewComment(res.data);
        })(),
        TIMEOUT,
      ),
    );
  }

  async openPullRequest(repo: RepoRef, payload: OpenPrPayload): Promise<{ url: string }> {
    return withRetry(() =>
      withTimeout(
        (async () => {
          const res = await this.octokit.rest.pulls.create({
            owner: repo.owner,
            repo: repo.name,
            title: payload.title,
            head: payload.head,
            base: payload.base,
            body: payload.body,
          });
          return { url: res.data.html_url };
        })(),
        TIMEOUT,
      ),
    );
  }

  async commitFiles(
    repo: RepoRef,
    payload: CommitFilesPayload,
  ): Promise<{ branch: string }> {
    return withRetry(() =>
      withTimeout(
        (async () => {
          const owner = repo.owner;
          const name = repo.name;
          const g = this.octokit.rest.git;

          // Parent commit: the target branch if it already exists (and is not
          // being reset), else the base.
          const branchRef = await orIfMissing(
            g.getRef({ owner, repo: name, ref: `heads/${payload.branch}` }),
            null,
          );
          const branchExists = branchRef !== null;
          const parentRef =
            branchRef && !payload.reset
              ? branchRef
              : await g.getRef({ owner, repo: name, ref: `heads/${payload.base}` });
          const parentSha = parentRef.data.object.sha;

          // New tree layered on the parent's tree (so unrelated files are kept).
          const parentCommit = await g.getCommit({ owner, repo: name, commit_sha: parentSha });
          const tree = await g.createTree({
            owner,
            repo: name,
            base_tree: parentCommit.data.tree.sha,
            tree: payload.files.map((f) => ({
              path: f.path,
              mode: '100644',
              type: 'blob',
              content: f.contents,
            })),
          });

          const commit = await g.createCommit({
            owner,
            repo: name,
            message: payload.message,
            tree: tree.data.sha,
            parents: [parentSha],
          });

          if (branchExists) {
            await g.updateRef({
              owner,
              repo: name,
              ref: `heads/${payload.branch}`,
              sha: commit.data.sha,
              force: true,
            });
          } else {
            await g.createRef({
              owner,
              repo: name,
              ref: `refs/heads/${payload.branch}`,
              sha: commit.data.sha,
            });
          }
          return { branch: payload.branch };
        })(),
        TIMEOUT,
      ),
    );
  }

  async findOpenPr(repo: RepoRef, branch: string): Promise<{ url: string } | null> {
    return withRetry(() =>
      withTimeout(
        (async () => {
          const res = await this.octokit.rest.pulls.list({
            owner: repo.owner,
            repo: repo.name,
            state: 'open',
            head: `${repo.owner}:${branch}`,
            per_page: 1,
          });
          const pr = res.data[0];
          return pr ? { url: pr.html_url } : null;
        })(),
        TIMEOUT,
      ),
    );
  }

  async getDefaultBranch(repo: RepoRef): Promise<string> {
    const res = await withRetry(() =>
      withTimeout(this.octokit.rest.repos.get({ owner: repo.owner, repo: repo.name }), TIMEOUT),
    ).catch(rethrowExternal);
    return res.data.default_branch;
  }

  async listDir(repo: RepoRef, path: string, ref: string): Promise<string[]> {
    return withRetry(() =>
      withTimeout(
        (async () => {
          const res = await orIfMissing(
            this.octokit.rest.repos.getContent({ owner: repo.owner, repo: repo.name, path, ref }),
            null,
          );
          return res && Array.isArray(res.data) ? res.data.map((entry) => entry.name) : [];
        })(),
        TIMEOUT,
      ),
    ).catch(rethrowExternal);
  }

  async listWorkflowRuns(
    repo: RepoRef,
    workflowFile: string,
    createdSince: string,
  ): Promise<GhWorkflowRun[]> {
    return withRetry(() =>
      withTimeout(
        (async () => {
          const runs = await orIfMissing(
            this.octokit.paginate(this.octokit.rest.actions.listWorkflowRuns, {
              owner: repo.owner,
              repo: repo.name,
              workflow_id: workflowFile,
              event: 'pull_request',
              status: 'completed',
              // GitHub's date filter works in whole seconds.
              created: `>=${createdSince.replace(/\.\d+Z$/, 'Z')}`,
              per_page: 100,
            }),
            [],
          );
          // GitHub lists only OPEN PRs on a run, so a merged PR needs a lookup by
          // head branch. Skipped runs reviewed nothing and don't need a number.
          const fromFork = (r: (typeof runs)[number]) => r.head_repository?.id !== r.repository.id;
          const needsPr = runs.filter(
            (r) => !r.pull_requests?.length && r.conclusion !== 'skipped' && !fromFork(r),
          );
          const pulls = needsPr.length > 0 ? await this.pullsUpdatedSince(repo, createdSince) : [];
          return runs.map((r) => ({
            id: String(r.id),
            attempt: r.run_attempt ?? 1,
            conclusion: r.conclusion,
            created_at: r.created_at,
            started_at: r.run_started_at ?? null,
            html_url: r.html_url,
            head_branch: r.head_branch,
            from_fork: fromFork(r),
            pr_number:
              r.pull_requests?.[0]?.number ??
              // Newest first: the PR of this branch that already existed at run time.
              pulls.find((p) => p.branch === r.head_branch && p.createdAt <= r.created_at)?.number ??
              null,
          }));
        })(),
        TIMEOUT,
      ),
    ).catch(rethrowExternal);
  }

  /**
   * PRs of every state touched since `since`, newest-created first. One list
   * instead of one request per run; `head.ref` survives branch deletion.
   */
  private async pullsUpdatedSince(
    repo: RepoRef,
    since: string,
  ): Promise<{ number: number; branch: string; createdAt: string }[]> {
    const pulls = await this.octokit.paginate(
      this.octokit.rest.pulls.list,
      {
        owner: repo.owner,
        repo: repo.name,
        state: 'all',
        sort: 'updated',
        direction: 'desc',
        per_page: 100,
      },
      (res, done) => {
        const last = res.data[res.data.length - 1];
        if (last && Date.parse(last.updated_at) < Date.parse(since)) done();
        return res.data
          .filter((p) => p.head.repo?.full_name === p.base.repo.full_name)
          .map((p) => ({ number: p.number, branch: p.head.ref, createdAt: p.created_at }));
      },
    );
    return pulls.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async downloadRunArtifact(
    repo: RepoRef,
    runId: string,
    opts: { name: string; notBefore: string; maxBytes: number },
  ): Promise<Uint8Array | null> {
    return withRetry(() =>
      withTimeout(
        (async () => {
          const list = await orIfMissing(
            this.octokit.rest.actions.listWorkflowRunArtifacts({
              owner: repo.owner,
              repo: repo.name,
              run_id: Number(runId),
              name: opts.name,
              per_page: 100,
            }),
            null,
          );
          const newest = (list?.data.artifacts ?? [])
            .filter(
              (a) =>
                a.name === opts.name &&
                !a.expired &&
                a.created_at !== null &&
                Date.parse(a.created_at) >= Date.parse(opts.notBefore),
            )
            .sort((a, b) => Date.parse(b.created_at!) - Date.parse(a.created_at!))[0];
          if (!newest || newest.size_in_bytes > opts.maxBytes) return null;

          const res = await orIfMissing(
            this.octokit.rest.actions.downloadArtifact({
              owner: repo.owner,
              repo: repo.name,
              artifact_id: newest.id,
              archive_format: 'zip',
            }),
            null,
          );
          if (!res) return null;
          const bytes = new Uint8Array(res.data as ArrayBuffer);
          return bytes.length > opts.maxBytes ? null : bytes;
        })(),
        TIMEOUT,
      ),
    ).catch(rethrowExternal);
  }

  async getIssue(repo: RepoRef, n: number): Promise<IssueMeta> {
    const res = await withRetry(() =>
      withTimeout(
        this.octokit.rest.issues.get({ owner: repo.owner, repo: repo.name, issue_number: n }),
        TIMEOUT,
      ),
    );
    return {
      number: res.data.number,
      title: res.data.title,
      body: res.data.body,
      state: res.data.state,
    };
  }

  async currentLogin(): Promise<string> {
    const res = await withRetry(() =>
      withTimeout(this.octokit.rest.users.getAuthenticated(), TIMEOUT),
    );
    return res.data.login;
  }
}
