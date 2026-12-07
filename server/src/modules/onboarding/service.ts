import type {
  OnboardingGenerateResult,
  OnboardingTour,
  OnboardingTourState,
  RepoRef,
} from '@devdigest/shared';
import { NotFoundError } from '../../platform/errors.js';
import { ONBOARDING_LIMITS } from './constants.js';
import {
  TourDraft,
  buildGroundingContext,
  buildSkeleton,
  buildTourMessages,
  decideMode,
  describeFailure,
  fitBudget,
  groundDraft,
  indexReason,
  isIndexed,
  mergePartial,
  raceTimeout,
  renderFileBlock,
  renderTourHeader,
  selectExcerptPaths,
  selectKeyFiles,
  truncateKeyFile,
  type ExcerptFile,
  type KeyFile,
  type TourFacts,
} from './domain.js';
import { buildFacts } from './facts.js';
import type { OnboardingDeps } from './ports.js';

const L = ONBOARDING_LIMITS;

/** Everything collected before the model call. */
interface TourInput {
  facts: TourFacts;
  keyFiles: KeyFile[];
  excerpts: ExcerptFile[];
  /** Key files skipped for the read cap (AC-16). */
  dropped: number;
}

/**
 * Onboarding tour use cases (M5): read the stored tour, request a generation
 * (one background job per repo), and the job body — deterministic facts →
 * ONE structured model call → grounding → one write. The job body never
 * throws: JobRunner retries a throwing handler, which would be a second paid
 * call (server/INSIGHTS 2026-11-19).
 */
export class OnboardingService {
  /** Per-repo in-process lock around check-then-enqueue (single API instance, AC-2). */
  private locks = new Map<string, Promise<void>>();

  constructor(private deps: OnboardingDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  private activeSince(): Date {
    return new Date(this.now().getTime() - L.staleJobMs);
  }

  private async requireRepo(workspaceId: string, repoId: string) {
    const repo = await this.deps.store.getRepo(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repository not found');
    return repo;
  }

  /** GET /repos/:id/onboarding — DB reads only, no model call, no file read (NFR-5). */
  async getState(workspaceId: string, repoId: string): Promise<OnboardingTourState> {
    await this.requireRepo(workspaceId, repoId);
    const [state, stored, jobId] = await Promise.all([
      this.deps.intel.getIndexState(repoId),
      this.deps.store.getTour(repoId),
      this.deps.store.findActiveJob(repoId, this.activeSince()),
    ]);
    const indexed = isIndexed(state);
    return {
      tour: stored?.tour ?? null,
      index: {
        indexed,
        status: indexed ? state.status : null,
        reason: indexed ? (state.reason ?? null) : null,
        commit_sha: indexed && state.lastIndexedSha !== '' ? state.lastIndexedSha : null,
        files_indexed: indexed ? state.filesIndexed : 0,
      },
      generation: {
        running: jobId !== null,
        job_id: jobId,
        last_error: stored?.lastError ?? null,
        last_error_at: stored?.lastErrorAt ?? null,
      },
    };
  }

  /**
   * POST /repos/:id/onboarding/generate — `not_indexed` without an index
   * (AC-3), the active job when one is queued / running (AC-2), else enqueue
   * one job and answer at once (AC-1).
   */
  async requestGeneration(workspaceId: string, repoId: string): Promise<OnboardingGenerateResult> {
    await this.requireRepo(workspaceId, repoId);
    const state = await this.deps.intel.getIndexState(repoId);
    if (!isIndexed(state)) return { state: 'not_indexed', job_id: null };
    return this.withRepoLock(repoId, async () => {
      const active = await this.deps.store.findActiveJob(repoId, this.activeSince());
      if (active) return { state: 'running', job_id: active };
      const job = await this.deps.jobs.enqueue(workspaceId, { workspaceId, repoId });
      return { state: 'accepted', job_id: job.id };
    });
  }

  private async withRepoLock<T>(repoId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(repoId) ?? Promise.resolve();
    let release!: () => void;
    const mine = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = prev.then(() => mine);
    this.locks.set(repoId, tail);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this.locks.get(repoId) === tail) this.locks.delete(repoId);
    }
  }

  /** The job body. Never throws. */
  async generate(job: { workspaceId: string; repoId: string }): Promise<void> {
    try {
      await this.run(job.workspaceId, job.repoId);
    } catch (err) {
      try {
        await this.deps.store.recordFailure(job.repoId, describeFailure(err, 'generation failed'));
      } catch {
        // Nothing left to report to; never rethrow from a job nobody awaits.
      }
    }
  }

  private async run(workspaceId: string, repoId: string): Promise<void> {
    const { store, intel } = this.deps;
    const repo = await store.getRepo(workspaceId, repoId);
    if (!repo) return;
    const state = await intel.getIndexState(repoId);
    if (!isIndexed(state)) return;
    const mode = decideMode(state);
    const existing = (await store.getTour(repoId))?.tour ?? null;
    const ref: RepoRef = { owner: repo.owner, name: repo.name };

    if (mode === 'skeleton_only' && existing) {
      // AC-29 → AC-5: keep the tour, record why it was not regenerated.
      await store.recordFailure(repoId, `index failed: ${indexReason(state)}`);
      return;
    }

    const input = await this.collect(repoId, ref, state.lastIndexedSha);
    const skeleton = buildSkeleton(input.facts);
    const incomplete = indexReason(state);
    const meta = (status: OnboardingTour['status'], reason: string | null) => ({
      status,
      reason,
      commit_sha: state.lastIndexedSha,
      generated_at: this.now().toISOString(),
      files_indexed: state.filesIndexed,
    });

    if (mode === 'skeleton_only') {
      await store.saveTour(repoId, {
        ...meta('skeleton', `index failed: ${incomplete}`),
        model: null,
        cost_usd: null,
        dropped_count: input.dropped,
        sections: skeleton,
      });
      return;
    }

    const systemPrompt = await this.deps.systemPrompt();
    const fit = this.fit(systemPrompt, input);
    const messages = buildTourMessages({
      systemPrompt,
      facts: input.facts,
      keyFiles: fit.keyFiles,
      excerpts: fit.excerpts,
      wrap: this.deps.wrap,
    });

    let result;
    try {
      const choice = await this.deps.resolveModel(workspaceId);
      const llm = await this.deps.llm(choice.provider);
      // Exactly one call (AC-19): no re-prompt; the race bounds a hung provider.
      result = await raceTimeout(
        llm.completeStructured({
          model: choice.model,
          schema: TourDraft,
          schemaName: 'OnboardingTourDraft',
          messages,
          temperature: 0,
          maxRetries: 0,
          timeoutMs: this.deps.timeoutMs,
          sessionId: `${repo.owner}/${repo.name}:onboarding`,
        }),
        this.deps.timeoutMs,
      );
    } catch (err) {
      const reason = describeFailure(err);
      if (existing) {
        await store.recordFailure(repoId, reason); // AC-5
      } else {
        await store.saveTour(repoId, {
          ...meta('skeleton', reason),
          model: null,
          cost_usd: null,
          dropped_count: input.dropped + fit.dropped,
          sections: mode === 'partial' ? mergePartial(skeleton, skeleton, incomplete) : skeleton,
        }); // AC-6
      }
      return;
    }

    const ctx = buildGroundingContext({ sent: [...fit.keyFiles, ...fit.excerpts], facts: input.facts });
    const grounded = groundDraft(result.data, ctx, input.facts);
    const partial = mode === 'partial';
    await store.saveTour(repoId, {
      ...meta(partial ? 'partial_index' : 'complete', partial ? incomplete : null),
      model: result.model,
      cost_usd: result.costUsd,
      dropped_count: input.dropped + fit.dropped + grounded.dropped,
      sections: partial ? mergePartial(grounded.sections, skeleton, incomplete) : grounded.sections,
    }); // AC-4; false = repo deleted meanwhile, result discarded (EC-21)
  }

  /** Facts + key files + excerpts, read at the index commit; `.env*` never read (AC-15). */
  private async collect(repoId: string, ref: RepoRef, sha: string): Promise<TourInput> {
    const { git, intel } = this.deps;
    const [allFiles, ranked, chains, endpoints] = await Promise.all([
      git.listFiles(ref, sha),
      intel.getTopFilesByRank(repoId, L.rankedFacts),
      intel.getCriticalPaths(repoId),
      intel.getEndpoints(repoId, L.endpointFiles),
    ]);
    const candidates = selectKeyFiles(allFiles);
    let dropped = 0;
    const keyReads = await Promise.all(candidates.map((c) => git.readBlob(ref, sha, c.path, L.readCapBytes)));
    const keyFiles: KeyFile[] = [];
    candidates.forEach((c, i) => {
      const read = keyReads[i]!;
      if (read.kind === 'ok') keyFiles.push({ ...c, content: truncateKeyFile(read.text, L.keyFileBytes).text });
      else if (read.kind === 'too_large') dropped += 1;
    });
    const excerptPaths = selectExcerptPaths(ranked, new Set(candidates.map((c) => c.path)));
    const excerptReads = await Promise.all(excerptPaths.map((p) => git.readBlob(ref, sha, p, L.readCapBytes)));
    const excerpts: ExcerptFile[] = [];
    excerptPaths.forEach((path, rank) => {
      const read = excerptReads[rank]!;
      if (read.kind === 'ok') excerpts.push({ path, rank, content: truncateKeyFile(read.text, L.excerptBytes).text });
    });
    const facts = buildFacts({ allFiles, keyFiles, rankedFiles: ranked, criticalChains: chains, endpoints });
    return { facts, keyFiles, excerpts, dropped };
  }

  /** Token budget over the exact rendered blocks (AC-17, SC-3). */
  private fit(systemPrompt: string, input: TourInput) {
    const { tokens, wrap } = this.deps;
    // +16 per block / +64 base: section headings and separators around the blocks.
    const baseTokens = tokens.count(systemPrompt) + tokens.count(renderTourHeader(wrap, input.facts)) + 64;
    return fitBudget({
      baseTokens,
      keyFiles: input.keyFiles,
      excerpts: input.excerpts,
      blockTokens: (file, kind) => tokens.count(renderFileBlock(wrap, kind, file)) + 16,
      budget: L.inputTokens,
    });
  }
}
