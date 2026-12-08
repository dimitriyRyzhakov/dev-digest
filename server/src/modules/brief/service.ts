import type {
  BlastRadius,
  BriefMissingInput,
  PrBrief,
  PrBriefResponse,
  PrIntentRecord,
  SmartDiff,
  UnifiedDiff,
} from '@devdigest/shared';
import { AppError, ExternalServiceError, NotFoundError } from '../../platform/errors.js';
import {
  BriefDraft,
  BriefTimeoutError,
  buildBriefFacts,
  buildBriefMessages,
  clipBrief,
  fitBriefBudget,
  groundBrief,
  hunkRanges,
  raceTimeout,
  renderBriefUser,
  sentGroundingFiles,
} from './domain.js';
import type { BriefDeps, BriefLog, BriefPullContext } from './ports.js';

const EMPTY_DIFF: UnifiedDiff = { raw: '', files: [] };

/** Run `fn`; on any failure log it and return `fallback` (each input is isolated, AC-20). */
async function isolated<T>(log: BriefLog, input: string, fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    log.warn({ input, err: (err as Error).message }, 'brief: input unavailable');
    return fallback;
  }
}

/**
 * PR Brief use cases (M5). `get` is a DB read only. `generate` collects the
 * brief facts (intent, blast, smart diff, stats, issues, attached specs) with
 * each failure isolated, fits the token budget, makes exactly ONE structured
 * model call (no Zod re-ask, D2), grounds + clips the answer in code and
 * stores it with the PR's head SHA. A failure stores nothing, so the previous
 * brief is kept (AC-23).
 */
export class BriefService {
  /** In-flight generations by workspace + PR: a concurrent request joins (D1, AC-18). */
  private inflight = new Map<string, Promise<PrBriefResponse>>();

  constructor(private deps: BriefDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  /** `GET /pulls/:id/brief` — stored brief or null, whatever the current head SHA (AC-2, AC-16). */
  async get(workspaceId: string, prId: string): Promise<PrBriefResponse> {
    const ctx = await this.deps.store.getPullContext(workspaceId, prId);
    if (!ctx) throw new NotFoundError('Pull request not found');
    return { brief: (await this.deps.store.get(prId)) ?? null };
  }

  /** `POST /pulls/:id/brief` — one generation per PR at a time; a concurrent call joins it. */
  generate(workspaceId: string, prId: string, log: BriefLog): Promise<PrBriefResponse> {
    const key = `${workspaceId}:${prId}`;
    const running = this.inflight.get(key);
    if (running) return running;
    const p = this.run(workspaceId, prId, log).finally(() => {
      if (this.inflight.get(key) === p) this.inflight.delete(key);
    });
    this.inflight.set(key, p);
    return p;
  }

  private async run(workspaceId: string, prId: string, log: BriefLog): Promise<PrBriefResponse> {
    const d = this.deps;
    const ctx = await d.store.getPullContext(workspaceId, prId);
    if (!ctx) throw new NotFoundError('Pull request not found');
    const { pull, repo } = ctx;

    const [intent, blast, smartDiff, diff, issues, specs] = await Promise.all([
      isolated<PrIntentRecord | null>(log, 'intent', () => d.intent(workspaceId, prId), null),
      isolated<BlastRadius | null>(log, 'blast', () => d.blast(workspaceId, prId, log), null),
      isolated<SmartDiff | null>(log, 'smart_diff', () => d.smartDiff(workspaceId, prId), null),
      isolated(log, 'hunks', () => this.loadHunks(ctx), EMPTY_DIFF),
      isolated(log, 'issues', () => d.issues(repo, pull, log), []),
      isolated(log, 'specs', () => d.specs(repo, pull.base, log), []),
    ]);

    const built = buildBriefFacts({ repo: repo.fullName, pull, files: ctx.files, intent, blast, smartDiff, issues, specs });
    const systemPrompt = await d.systemPrompt();
    const fit = fitBriefBudget(
      built.facts,
      (text) => d.tokens.count(text),
      (facts) => `${systemPrompt}\n${renderBriefUser(facts, d.wrap)}`,
    );
    const missing: BriefMissingInput[] = [...built.missing, ...fit.cut];
    const messages = buildBriefMessages({ systemPrompt, facts: fit.facts, wrap: d.wrap });

    let result;
    try {
      const choice = await d.resolveModel(workspaceId);
      const llm = await d.llm(choice.provider);
      // Exactly one call (AC-3, D2): no re-prompt; the race bounds a hung provider.
      result = await raceTimeout(
        llm.completeStructured({
          model: choice.model,
          schema: BriefDraft,
          schemaName: 'PrBriefDraft',
          messages,
          temperature: 0,
          maxRetries: 0,
          timeoutMs: d.timeoutMs,
          sessionId: `${repo.owner}/${repo.name}#${pull.number}:brief`,
        }),
        d.timeoutMs,
      );
    } catch (err) {
      throw this.failure(err, prId, log);
    }

    const noFiles = ctx.files.length === 0;
    // Ground only against what the model was sent (post-cap, post-budget facts).
    const sent = sentGroundingFiles(
      fit.facts,
      ctx.files.map((f) => f.path),
      blast,
    );
    const grounded = groundBrief(result.data, { ...sent, hunks: hunkRanges(diff) });
    const clipped = clipBrief(
      noFiles ? { summary: grounded.summary, risks: [], review_focus: [] } : grounded, // AC-27
    );
    const dropped =
      grounded.dropped +
      clipped.dropped +
      (noFiles ? grounded.risks.length + grounded.review_focus.length : 0);

    const brief: PrBrief = {
      summary: clipped.summary,
      risks: clipped.risks,
      review_focus: clipped.review_focus,
      head_sha: pull.headSha,
      missing_inputs: missing,
      model: result.model,
      cost_usd: result.costUsd,
      tokens_in: result.tokensIn,
      tokens_out: result.tokensOut,
      generated_at: this.now().toISOString(),
    };
    await d.store.save(prId, brief);
    // AC-28 — one result line.
    log.info(
      {
        prId,
        prNumber: pull.number,
        model: brief.model,
        tokensIn: brief.tokens_in,
        tokensOut: brief.tokens_out,
        costUsd: brief.cost_usd,
        dropped,
        missing,
      },
      'brief: generated',
    );
    return { brief };
  }

  private loadHunks(ctx: BriefPullContext): Promise<UnifiedDiff> {
    return ctx.files.length === 0 ? Promise.resolve(EMPTY_DIFF) : this.deps.hunks(ctx);
  }

  /**
   * AC-23 — a stable reason for the client; the raw provider message stays in
   * the server log (SDK errors can carry request ids / key hints).
   */
  private failure(err: unknown, prId: string, log: BriefLog): AppError {
    log.warn({ prId, err: (err as Error)?.message ?? String(err) }, 'brief: generation failed');
    if (err instanceof AppError) return err;
    if (err instanceof BriefTimeoutError || /timed out/i.test((err as Error)?.message ?? '')) {
      return new AppError(
        'brief_timeout',
        `PR brief generation timed out after ${Math.round(this.deps.timeoutMs / 1000)}s; the previous brief is kept. Try again.`,
        504,
      );
    }
    return new ExternalServiceError('PR brief generation failed; the previous brief is kept.', {
      reason: 'llm_error',
    });
  }
}
