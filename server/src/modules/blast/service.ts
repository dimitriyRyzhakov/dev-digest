import type { BlastRadius, GitHubClient, PrDetail, PrHistory, PrHistoryItem, RepoRef } from '@devdigest/shared';
import { NotFoundError } from '../../platform/errors.js';
import { HISTORY_LIMITS } from './constants.js';
import { firstSentence, selectPriorPrs, toBlastRadius, type PathCommitInput } from './domain.js';
import type { BlastDeps, BlastLog } from './ports.js';

const EMPTY_HISTORY: PrHistory = { history: [] };

/**
 * Blast radius use cases (M4). `getBlast` is one read of the repo-intel index —
 * no LLM, no network, no re-parse. `getHistory` reads the local clone's git log
 * and GitHub PR metadata; every failure past the 404 degrades to an empty list.
 */
export class BlastService {
  constructor(private deps: BlastDeps) {}

  async getBlast(workspaceId: string, prId: string, log: BlastLog): Promise<BlastRadius> {
    const pull = await this.deps.store.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');

    const started = Date.now();
    const result = await this.deps.blast(pull.repoId, pull.paths);
    const blast = toBlastRadius(result);
    log.info(
      {
        prId,
        repoId: pull.repoId,
        degraded: blast.degraded ?? false,
        reason: blast.reason ?? null,
        symbols: blast.changed_symbols.length,
        callers: result.callers.length,
        ms: Date.now() - started,
      },
      'blast: served from index',
    );
    return blast;
  }

  async getHistory(workspaceId: string, prId: string): Promise<PrHistory> {
    const pull = await this.deps.store.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');

    const paths = pull.paths.slice(0, HISTORY_LIMITS.maxFiles);
    if (paths.length === 0) return EMPTY_HISTORY;
    const repo: RepoRef = { owner: pull.owner, name: pull.name };

    let commits: PathCommitInput[];
    try {
      commits = await this.deps.logPaths(repo, pull.base, paths, HISTORY_LIMITS.maxCommits);
    } catch {
      return EMPTY_HISTORY;
    }

    const prior = selectPriorPrs(commits, pull.number, paths, HISTORY_LIMITS.maxPrs);
    if (prior.length === 0) return EMPTY_HISTORY;

    let github: Pick<GitHubClient, 'getPullRequest'>;
    try {
      github = await this.deps.github();
    } catch {
      return EMPTY_HISTORY; // no token / GitHub not configured
    }

    const details = await Promise.allSettled(prior.map((p) => github.getPullRequest(repo, p.number)));
    const history: PrHistoryItem[] = [];
    details.forEach((d, i) => {
      if (d.status !== 'fulfilled') return;
      const ref = prior[i]!;
      history.push(toHistoryItem(ref.number, d.value, ref.date, ref.filesOverlap));
    });
    return { history };
  }
}

function toHistoryItem(
  number: number,
  detail: PrDetail,
  fallbackDate: string,
  filesOverlap: string[],
): PrHistoryItem {
  return {
    pr_number: number,
    title: detail.title,
    author: detail.author,
    merged_at: detail.merged_at ?? fallbackDate,
    files_overlap: filesOverlap,
    notes: firstSentence(detail.body),
  };
}
