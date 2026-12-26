import type { Container } from '../../platform/container.js';
import type { Provider, Review, RunTrace, SkillBlock, UnifiedDiff } from '@devdigest/shared';
import {
  reviewPullRequest,
  countBlockers,
  renderSkillBlock,
  type PromptSkill,
} from '@devdigest/reviewer-core';
import { RunLogger } from '../../platform/run-logger.js';
import type { ReviewRepository, FindingRow, ReviewRow } from './repository.js';
import { REVIEW_STRATEGY } from './constants.js';
import { taskLine } from './helpers.js';
import { loadDiff } from './diff-loader.js';
import type {
  IntentPullInput,
  IntentRepoInput,
  PrIntentResolver,
  ProjectContextResolver,
  ProjectContextRunInput,
  ResolvedPrIntent,
  RunAgentInput,
  RunPullInput,
  RunRepoInput,
} from './ports.js';

/** What a run resolved for its Project context block (M5), kept for every trace path. */
type RunProjectContext = Awaited<ReturnType<ProjectContextResolver['resolveForRun']>>;

/** Thrown by a run when the user cancels it mid-flight (between map files). */
export class RunCancelledError extends Error {
  constructor() {
    super('Run cancelled');
    this.name = 'RunCancelledError';
  }
}

/** Minimal structured logger (pino-compatible: (obj, msg)) for runtime logs. */
export type Logger = {
  info: (obj: unknown, msg?: string) => void;
  warn: (obj: unknown, msg?: string) => void;
  error: (obj: unknown, msg?: string) => void;
  debug: (obj: unknown, msg?: string) => void;
};

// A reduced "Review per file" — same schema as Review (the model returns a small
// Review per file; we merge findings + take the worst verdict / mean score).
export type RunOutcome = {
  review: ReviewRow;
  findings: FindingRow[];
  grounding: string;
  raw: Review;
};

/**
 * Owns the background execution of queued agent runs (extracted from
 * ReviewService). Loads the diff once, resolves the PR intent once (M3 shared
 * pre-step, through the `PrIntentResolver` port), then map-reduces each agent,
 * streaming events over the runBus and persisting each review. Per-agent
 * failures are isolated; an intent failure never fails a run.
 */
export class ReviewRunExecutor {
  constructor(
    private container: Container,
    private repo: ReviewRepository,
    private agents: Container['agentsRepo'],
    private intent: PrIntentResolver,
    private projectContext: ProjectContextResolver,
  ) {}

  /**
   * Background execution of the queued agent runs (NOT awaited by the route).
   * Loads the diff + intent once, then map-reduces each agent, streaming events
   * over the runBus and persisting each review. Per-agent failures are isolated.
   * Agents run one after another; `parallel` (multi-runs, M7) starts all at once.
   */
  async executeRuns(
    workspaceId: string,
    pull: RunPullInput,
    repo: RunRepoInput,
    jobs: { agent: RunAgentInput; runId: string }[],
    logger?: Logger,
    opts: { parallel?: boolean } = {},
  ): Promise<void> {
    // ONE logger fanned out over every queued run: shared pre-work (diff +
    // intent) is streamed into each target agent's Live Log and persisted into
    // each run's trace. Per-agent work below narrows it to a single run.
    const runLog = new RunLogger(
      this.container.runBus,
      jobs.map((j) => j.runId),
      logger,
      { prId: pull.id },
    );

    // Pre-work failure (e.g. diff load) fails EVERY queued run. The error was
    // already emitted via runLog (fanned out → in each run's buffer); here we
    // mark the rows failed and persist the buffered log so it survives a reload.
    const failAll = async (msg: string) => {
      for (const { runId, agent } of jobs) {
        await this.repo
          .completeAgentRun(runId, {
            status: 'failed',
            durationMs: 0,
            tokensIn: 0,
            tokensOut: 0,
            findingsCount: 0,
            grounding: '0/0 passed',
            error: msg,
          })
          .catch(() => undefined);
        await this.repo
          .saveRunTrace(runId, this.traceFromBuffer(runId, pull, agent, '0/0 passed'))
          .catch(() => undefined);
        this.container.runBus.complete(runId);
      }
    };

    let diff: UnifiedDiff;
    try {
      diff = await runLog.step('Loading PR diff', () => loadDiff(this.container, this.repo, workspaceId, pull, repo), {
        kind: 'tool',
      });
    } catch (err) {
      runLog.error(`Failed to load PR diff: ${(err as Error).message}`);
      await failAll(`Failed to load PR diff: ${(err as Error).message}`);
      return;
    }
    runLog.info(`Diff ready — ${diff.files.length} changed file(s); starting ${jobs.length} agent run(s)`);

    // M3 — ONE intent resolution per run request, shared by every agent.
    // Never throws: on failure the review continues without intent.
    const intent = await this.resolveIntent(
      workspaceId,
      {
        id: pull.id,
        number: pull.number,
        title: pull.title,
        body: pull.body,
        branch: pull.branch,
        headSha: pull.headSha,
      },
      { owner: repo.owner, name: repo.name, fullName: repo.fullName, clonePath: repo.clonePath },
      diff,
      runLog,
    );

    // Never rejects: one agent's failure must not stop or hide the others.
    const runJob = async ({ agent, runId }: { agent: RunAgentInput; runId: string }) => {
      const agentStart = Date.now();
      logger?.info(
        { runId, agent: agent.name, provider: agent.provider, model: agent.model, prId: pull.id },
        `review: agent "${agent.name}" started (${agent.provider}/${agent.model})`,
      );
      try {
        const outcome = await this.runOneAgent(workspaceId, pull, repo, diff, agent, runId, runLog, intent);
        logger?.info(
          {
            runId,
            agent: agent.name,
            findings: outcome.findings.length,
            grounding: outcome.grounding,
            durationMs: Date.now() - agentStart,
          },
          `review: agent "${agent.name}" done — ${outcome.findings.length} finding(s)`,
        );
      } catch (err) {
        // runOneAgent already persisted the failure/cancel (status + error +
        // trace) and completed the bus; here we only log at the run level.
        const cancelled = err instanceof RunCancelledError;
        logger?.[cancelled ? 'info' : 'error'](
          { runId, agent: agent.name, err: (err as Error).message, durationMs: Date.now() - agentStart },
          `review: agent "${agent.name}" ${cancelled ? 'cancelled' : 'failed'}`,
        );
      }
    };

    if (opts.parallel) {
      await Promise.all(jobs.map(runJob));
    } else {
      for (const job of jobs) await runJob(job);
    }
  }

  /**
   * M3 — the shared intent pre-step. Logs into every queued run (fanned-out
   * logger). Any error (no model key, timeout, invalid output, DB) is logged
   * and swallowed: the review runs without intent.
   */
  private async resolveIntent(
    workspaceId: string,
    pull: IntentPullInput,
    repo: IntentRepoInput,
    diff: UnifiedDiff,
    runLog: RunLogger,
  ): Promise<ResolvedPrIntent | null> {
    try {
      return await this.intent.resolveForReview({ workspaceId, pull, repo, diff, log: runLog });
    } catch (err) {
      runLog.error(`Intent failed — continuing review without intent: ${(err as Error).message}`);
      return null;
    }
  }

  /** Execute a single agent's review against a PR, streaming progress. */
  private async runOneAgent(
    workspaceId: string,
    pull: RunPullInput,
    repo: RunRepoInput,
    diff: UnifiedDiff,
    agent: RunAgentInput,
    runId: string,
    parentLog: RunLogger,
    intent: ResolvedPrIntent | null,
  ): Promise<RunOutcome> {
    const start = Date.now();
    // Narrow the fanned-out pre-work logger to THIS run; the shared diff and
    // intent events (resolveIntent) are already in this run's buffer, so the
    // persisted trace below (built from the buffer) includes them too.
    const runLog = parentLog.forRun(runId, { agent: agent.name });
    // M5 — set once the docs are resolved, so a failed / cancelled run's trace
    // keeps its Project context entries too (AC-30).
    let projectContext: RunProjectContext | null = null;

    runLog.info(`Starting review with agent "${agent.name}" (${agent.provider}/${agent.model})`);

    try {
      // Resolve the agent's LLM provider. (container.llm throws if the provider
      // key is missing — caught below and persisted as a failed run.)
      const llm = await runLog.step(
        `Resolving ${agent.provider} provider`,
        () => this.container.llm(agent.provider as Provider),
        { kind: 'tool' },
      );

      // Per-agent repo-intel toggle (Agent editor). When an agent opts out we
      // skip all enrichment entirely so its prompt is identical to the
      // repo-intel-off baseline — independent of the global REPO_INTEL_ENABLED
      // flag, which still gates the facade internally.
      const repoIntelOn = agent.repoIntel !== false;
      if (!repoIntelOn) runLog.info('Repo intel disabled for this agent — skipping context enrichment');

      // T1.3 — callers-in-prompt. Best-effort: when repo-intel is off the facade
      // returns []; we omit the section and behavior is identical to the
      // pre-T1.3 prompt (acceptance #10).
      const callersDigest = repoIntelOn
        ? await this.buildCallersDigest(pull.repoId, diff, runLog)
        : undefined;

      // T3 — repo skeleton + "changed files are top-5%" framing. Both best-
      // effort: when repo-intel is off / unindexed the facade degrades and the
      // prompt is identical to the pre-T3 shape.
      const repoMap = repoIntelOn ? await this.buildRepoMapDigest(pull.repoId, runLog) : undefined;
      const rankNote = repoIntelOn ? await this.buildRankNote(pull.repoId, diff, runLog) : '';

      const task = taskLine(pull) + rankNote;

      // M2 — skills: linked + enabled for this agent + enabled globally, in
      // link order. Rendered into the system message by the engine.
      const skills = await this.resolveSkills(agent.id, runLog);

      // M5 — attached project docs (agent's, then each sent skill's), read
      // from the tip of the PR's base branch. Independent of the repo-intel
      // toggle (AC-18). Nothing attached → no section, prompt unchanged (AC-24).
      projectContext = await this.resolveProjectContext(
        {
          agentId: agent.id,
          agentName: agent.name,
          repo: { id: repo.id, owner: repo.owner, name: repo.name, clonePath: repo.clonePath },
          base: pull.base,
          sentSkills: skills.blocks.map((b) => ({ id: b.skill_id, name: b.name })),
          rawDiff: diff.raw,
        },
        runLog,
      );

      // ---- Engine: assemble → single-pass → grounding -----------------------
      // The pure review pipeline lives in @devdigest/reviewer-core (shared with
      // the CI runner). The service owns only I/O: repo-intel context resolution
      // above, and persistence + observability below.
      const outcome = await reviewPullRequest({
        systemPrompt: agent.systemPrompt,
        model: agent.model,
        diff,
        llm,
        // Per-agent review strategy (configured in the Agent editor); falls back
        // to the studio default. single-pass = whole diff in one call.
        strategy: agent.strategy ?? REVIEW_STRATEGY,
        // T1.3 — pass the callers digest only when we built one. assemblePrompt
        // omits the section when this is empty/undefined.
        ...(callersDigest ? { callers: callersDigest } : {}),
        // T3 — repo skeleton, same omit-when-empty contract.
        ...(repoMap ? { repoMap } : {}),
        // PR author's description/body — untrusted; assemblePrompt wraps +
        // truncates it. Omitted when the PR has no body.
        ...(pull.body ? { prDescription: pull.body } : {}),
        // M3 — the resolved intent (same block for every chunk). Omitted when
        // the pre-step failed → prompt identical to the pre-M3 one.
        ...(intent ? { intent: this.intent.toPromptIntent(intent) } : {}),
        ...(skills.prompt.length > 0 ? { skills: skills.prompt } : {}),
        ...(projectContext.docs.length > 0 ? { specs: projectContext.docs } : {}),
        task,
        sessionId: `${repo.owner}/${repo.name}#${pull.number}:${agent.name}`,
        onEvent: (e) => runLog.event(e.kind, e.msg, e.data),
        checkCancelled: () => {
          if (this.container.runBus.isCancelled(runId)) throw new RunCancelledError();
        },
      });
      const { tokensIn, tokensOut, costUsd, grounding } = outcome;

      const keptFindings = outcome.review.findings;

      // ---- Persist review + findings ----------------------------------------
      const review = await this.repo.insertReview({
        workspaceId,
        prId: pull.id,
        agentId: agent.id,
        runId,
        kind: 'review',
        verdict: outcome.review.verdict,
        summary: outcome.review.summary,
        score: outcome.review.score,
        model: agent.model,
      });
      const findingRows = await this.repo.insertFindings(review.id, keptFindings);
      runLog.result(`Persisted review ${review.id} with ${findingRows.length} finding(s)`);

      // Mark the commit this review ran against so the PR list can tell
      // reviewed / needs-review (head moved) / stale apart.
      await this.repo.markReviewed(pull.id, pull.headSha);

      const durationMs = Date.now() - start;

      // Deterministic blocker count (severity ≥ the agent's gate) — the signal
      // the timeline colors on, NOT the model's self-reported verdict.
      const blockers = countBlockers(keptFindings, agent.ciFailOn);

      // ---- Observability: agent_runs + ONE run_traces document --------------
      await this.repo.completeAgentRun(runId, {
        status: 'done',
        durationMs,
        tokensIn,
        tokensOut,
        costUsd,
        findingsCount: findingRows.length,
        grounding,
        score: outcome.review.score,
        blockers,
        error: null,
      });

      const trace: RunTrace = {
        config: {
          agent: agent.name,
          version: String(agent.version),
          provider: agent.provider,
          model: agent.model,
          pr: pull.number,
          source: 'local',
        },
        stats: {
          duration_ms: durationMs,
          tokens_in: tokensIn,
          tokens_out: tokensOut,
          cost_usd: costUsd,
          findings: findingRows.length,
          grounding,
        },
        prompt_assembly: {
          ...outcome.assembly,
          skill_blocks: skills.blocks.length > 0 ? skills.blocks : null,
        },
        tool_calls: outcome.chunks.map((c) => ({
          tool: 'review_file',
          args: c.label,
          meta: outcome.mode,
          ms: Math.round(durationMs / Math.max(outcome.chunks.length, 1)),
        })),
        raw_output: outcome.raw,
        memory_pulled: [],
        // Spec/plan files the intent pre-step read (M3).
        specs_read: intent ? intent.sources.filter((s) => s.kind === 'spec').map((s) => s.ref) : [],
        intent: intent ? this.intent.toTraceSnapshot(intent) : null,
        // M5 — attached docs, sent or skipped, in send order.
        project_context: projectContext.entries,
        project_context_unavailable: projectContext.unavailable,
        // Persisted log = the run's FULL event buffer (incl. shared pre-work:
        // diff load + intent), not just events recorded inside this method.
        log: runLog.logFor(runId),
      };
      runLog.info('Run complete; trace persisted');
      await this.repo.saveRunTrace(runId, trace);
      this.container.runBus.complete(runId);

      return { review, findings: findingRows, grounding, raw: outcome.review };
    } catch (err) {
      // Failure/cancel: persist status + the error text + the log-so-far so the
      // run (and WHY it failed) is visible on the UI after a reload.
      const cancelled = err instanceof RunCancelledError;
      const status = cancelled ? 'cancelled' : 'failed';
      const msg = cancelled ? 'Cancelled by user' : (err as Error).message;
      runLog.error(cancelled ? 'Run cancelled by user' : `Run failed: ${msg}`);
      await this.repo
        .completeAgentRun(runId, {
          status,
          durationMs: Date.now() - start,
          tokensIn: 0,
          tokensOut: 0,
          findingsCount: 0,
          grounding: '0/0 passed',
          error: msg,
        })
        .catch(() => undefined);
      await this.repo
        .saveRunTrace(
          runId,
          this.traceFromBuffer(runId, pull, agent, '0/0 passed', Date.now() - start, projectContext),
        )
        .catch(() => undefined);
      this.container.runBus.complete(runId);
      throw err;
    }
  }

  /**
   * M5 — the run's attached project docs. Any error (DB, git) is logged and
   * swallowed: the review runs without a Project context block.
   */
  private async resolveProjectContext(
    input: ProjectContextRunInput,
    runLog: RunLogger,
  ): Promise<RunProjectContext> {
    try {
      return await this.projectContext.resolveForRun(input, runLog);
    } catch (err) {
      runLog.error(`Project context failed — continuing without attached docs: ${(err as Error).message}`);
      return { docs: [], entries: [], unavailable: null };
    }
  }

  /**
   * M2 — the skills this run sends: linked to the agent, enabled for it, and
   * enabled globally, in link order. Also returns the per-skill trace blocks
   * (tokens counted on exactly the text the engine renders for that skill).
   */
  private async resolveSkills(
    agentId: string,
    runLog: RunLogger,
  ): Promise<{ prompt: PromptSkill[]; blocks: SkillBlock[] }> {
    const links = await this.container.agentsRepo.linkedSkills(agentId);
    const active = links.filter((l) => l.enabled && l.skill.enabled);
    const prompt = active.map((l) => ({
      name: l.skill.name,
      description: l.skill.description,
      body: l.skill.body,
    }));
    const blocks = active.map((l, i) => ({
      skill_id: l.skill.id,
      name: l.skill.name,
      version: l.skill.version,
      tokens: this.container.tokenizer.count(renderSkillBlock(prompt[i]!, i)),
    }));
    if (blocks.length > 0) {
      const total = blocks.reduce((n, b) => n + b.tokens, 0);
      runLog.info(
        `Skills attached: ${blocks.length} (${blocks.map((b) => b.name).join(', ')}) · ~${total} token(s)`,
      );
    } else {
      runLog.info('No skills attached to this agent');
    }
    return { prompt, blocks };
  }

  /**
   * Build a compact "Callers of changed symbols" digest for the prompt.
   *
   * Returns `undefined` when nothing should be added (flag off, no callers
   * found, or repo-intel errors) — `reviewPullRequest` omits the section in
   * that case (acceptance #10: flag off → identical prompt).
   *
   * Compact format: one bullet per caller, grouped by file. Trimmed (limit 10
   * rows per `getCallerSignatures` call) so the section stays under ~600
   * tokens even on heavy PRs.
   */
  private async buildCallersDigest(
    repoId: string,
    diff: UnifiedDiff,
    runLog: RunLogger,
  ): Promise<string | undefined> {
    const changedFiles = diff.files.map((f) => f.path);
    if (changedFiles.length === 0) return undefined;
    let rows;
    try {
      rows = await this.container.repoIntel.getCallerSignatures(repoId, changedFiles, 10);
    } catch (err) {
      // Never let an enrichment break the run — surface only as a Live Log info.
      runLog.info(`callers digest: repoIntel failed — ${(err as Error).message}`);
      return undefined;
    }
    if (rows.length === 0) return undefined;

    const byFile = new Map<string, string[]>();
    for (const r of rows) {
      const lines = byFile.get(r.file) ?? [];
      lines.push(`- \`${r.symbol}\` — ${r.signature}`);
      byFile.set(r.file, lines);
    }
    const out: string[] = [];
    for (const [file, lines] of byFile) {
      out.push(`### ${file}`);
      out.push(...lines);
    }
    runLog.info(`callers digest: ${rows.length} caller signature(s) attached`);
    return out.join('\n');
  }

  /**
   * T3 — fetch the cached repo skeleton for the prompt's `## Repo skeleton`
   * slot. Returns `undefined` when repo-intel is off / the repo isn't indexed
   * (the facade degrades), so the prompt stays identical to the pre-T3 shape.
   */
  private async buildRepoMapDigest(
    repoId: string,
    runLog: RunLogger,
  ): Promise<string | undefined> {
    try {
      const map = await this.container.repoIntel.getRepoMap(repoId);
      if (map.degraded || map.text.trim().length === 0) return undefined;
      runLog.info(`repo map: ${map.tokens} token(s) attached (cached=${map.cached})`);
      return map.text;
    } catch (err) {
      runLog.info(`repo map: repoIntel failed — ${(err as Error).message}`);
      return undefined;
    }
  }

  /**
   * T3 — a one-line "N of M changed files are in the top 5% most-depended-on"
   * note appended to the task framing, so the model prioritises hot core files.
   * Empty string when repo-intel is off / no changed file is hot.
   */
  private async buildRankNote(
    repoId: string,
    diff: UnifiedDiff,
    runLog: RunLogger,
  ): Promise<string> {
    const changedFiles = diff.files.map((f) => f.path);
    if (changedFiles.length === 0) return '';
    try {
      const ranks = await this.container.repoIntel.getFileRank(repoId, changedFiles);
      if (ranks.length === 0) return '';
      const hot = ranks.filter((r) => r.percentile >= 95);
      if (hot.length === 0) return '';
      runLog.info(`file rank: ${hot.length}/${changedFiles.length} changed file(s) in top 5%`);
      return `\n\n${hot.length} of ${changedFiles.length} changed file(s) are in the top 5% most-depended-on (high blast risk) — prioritise their correctness.`;
    } catch {
      return '';
    }
  }

  /**
   * A minimal RunTrace whose `log` is the run's full SSE buffer — persisted on
   * failure/cancel (and pre-work failures) so the events (and WHY it failed)
   * survive a reload, not just the in-memory stream.
   */
  private traceFromBuffer(
    runId: string,
    pull: RunPullInput,
    agent: RunAgentInput,
    grounding: string,
    durationMs = 0,
    projectContext: RunProjectContext | null = null,
  ): RunTrace {
    return {
      config: {
        agent: agent.name,
        version: String(agent.version),
        provider: agent.provider,
        model: agent.model,
        pr: pull.number,
        source: 'local',
      },
      stats: { duration_ms: durationMs, tokens_in: 0, tokens_out: 0, findings: 0, grounding },
      prompt_assembly: { system: agent.systemPrompt, skills: null, memory: null, specs: null, user: '' },
      tool_calls: [],
      raw_output: '',
      memory_pulled: [],
      specs_read: [],
      intent: null,
      ...(projectContext
        ? {
            project_context: projectContext.entries,
            project_context_unavailable: projectContext.unavailable,
          }
        : {}),
      log: this.container.runBus.buffer(runId).map((e) => ({ t: e.t, kind: e.kind, msg: e.msg })),
    };
  }
}
