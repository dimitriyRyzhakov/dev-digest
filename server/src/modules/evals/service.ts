import type {
  AgentEvalCase,
  AgentEvalCaseDraft,
  AgentEvalCaseInput,
  AgentEvalCaseList,
  AgentEvalComparison,
  AgentEvalDashboard,
  AgentEvalRun,
  AgentEvalRunDetail,
} from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { ConflictError, NotFoundError, ValidationError } from '../../platform/errors.js';
import { buildDraft } from './draft.js';
import { EvalsRepository, type CaseWriteResult } from './repository.js';
import { EvalRunner } from './runner.js';
import { validateCase } from './validation.js';

/**
 * Evals service (application layer). Orchestrates the repository and the
 * runner; no SQL here. Runs are executed fire-and-forget after the queued run
 * row (with its frozen snapshot) has been inserted.
 */

export const NO_PATCH_REASON = 'the cited file has no diff to replay';
export const UNTRIAGED_REASON = 'the finding must be accepted or dismissed first';
export const EMPTY_SET_MESSAGE = 'eval set is empty';
const DEFAULT_RUN_LIMIT = 20;

type Repo = Pick<
  EvalsRepository,
  | 'getDatasetVersion'
  | 'listCases'
  | 'getCase'
  | 'findCaseBySourceFinding'
  | 'getFindingContext'
  | 'insertCase'
  | 'updateCase'
  | 'deleteCase'
  | 'insertQueuedRun'
  | 'getRun'
  | 'getRunDetail'
  | 'listRuns'
  | 'dashboard'
  | 'reapInterrupted'
>;
type Runner = Pick<EvalRunner, 'execute'>;

export interface EvalsServiceDeps {
  repo?: Repo;
  runner?: Runner;
  /** Called when the fire-and-forget runner promise rejects. */
  onRunError?: (runId: string, err: unknown) => void;
}

export class EvalsService {
  private readonly repo: Repo;
  private readonly runner: Runner;
  private readonly onRunError: (runId: string, err: unknown) => void;

  constructor(container: Container, deps: EvalsServiceDeps = {}) {
    const repo = new EvalsRepository(container.db);
    this.repo = deps.repo ?? repo;
    this.runner = deps.runner ?? new EvalRunner(repo, (p) => container.llm(p as 'openai' | 'anthropic' | 'openrouter'));
    this.onRunError =
      deps.onRunError ??
      ((runId, err) => console.error(`[evals] run ${runId} crashed`, err));
  }

  // ------------------------------------------------------------------ cases

  private async requireAgent(ws: string, agentId: string): Promise<void> {
    if ((await this.repo.getDatasetVersion(ws, agentId)) === null) {
      throw new NotFoundError('Agent not found');
    }
  }

  private assertValid(input: AgentEvalCaseInput): void {
    const errors = validateCase(input);
    if (errors.length > 0) throw new ValidationError('Invalid eval case', errors);
  }

  async listCases(ws: string, agentId: string): Promise<AgentEvalCaseList> {
    const list = await this.repo.listCases(ws, agentId);
    if (!list) throw new NotFoundError('Agent not found');
    return list;
  }

  async getCase(ws: string, agentId: string, caseId: string): Promise<AgentEvalCase> {
    const c = await this.repo.getCase(ws, agentId, caseId);
    if (!c) throw new NotFoundError('Eval case not found');
    return c;
  }

  async createCase(ws: string, agentId: string, input: AgentEvalCaseInput): Promise<CaseWriteResult> {
    await this.requireAgent(ws, agentId);
    this.assertValid(input);
    if (input.source_finding_id) {
      const existing = await this.repo.findCaseBySourceFinding(ws, agentId, input.source_finding_id);
      if (existing) {
        throw new ConflictError('A case for this finding already exists', {
          existing_case_id: existing.id,
        });
      }
    }
    return this.repo.insertCase(ws, agentId, input);
  }

  async updateCase(
    ws: string,
    agentId: string,
    caseId: string,
    input: AgentEvalCaseInput,
  ): Promise<CaseWriteResult> {
    await this.requireAgent(ws, agentId);
    this.assertValid(input);
    return this.repo.updateCase(ws, agentId, caseId, input);
  }

  async deleteCase(ws: string, agentId: string, caseId: string): Promise<{ dataset_version: number }> {
    await this.requireAgent(ws, agentId);
    return this.repo.deleteCase(ws, agentId, caseId);
  }

  /** Prefilled case from a triaged finding; 422 with a reason when it cannot be replayed. */
  async draftFromFinding(
    ws: string,
    findingId: string,
    agentId?: string,
  ): Promise<AgentEvalCaseDraft> {
    const ctx = await this.repo.getFindingContext(ws, findingId);
    if (!ctx) throw new NotFoundError('Finding not found');
    const targetAgent = agentId ?? ctx.agentId ?? undefined;
    const existing = targetAgent
      ? await this.repo.findCaseBySourceFinding(ws, targetAgent, findingId)
      : null;
    // Triage timestamps are optional on the context type; absent => treated as untriaged.
    const f = ctx.finding as typeof ctx.finding & {
      acceptedAt?: Date | null;
      dismissedAt?: Date | null;
    };
    const result = buildDraft({
      finding: { ...f, acceptedAt: f.acceptedAt ?? null, dismissedAt: f.dismissedAt ?? null },
      review: { agentId: ctx.agentId },
      pr: { title: ctx.pr.title, body: ctx.pr.body },
      prFiles: ctx.files,
    });
    if ('error' in result) {
      throw new ValidationError(result.error === 'no_patch' ? NO_PATCH_REASON : UNTRIAGED_REASON, {
        reason: result.error,
        existing_case_id: existing?.id ?? null,
      });
    }
    return {
      ...result,
      ...(agentId ? { agent_id: agentId } : {}),
      existing_case_id: existing?.id ?? null,
    };
  }

  // ------------------------------------------------------------------- runs

  /** Inserts a queued run (snapshot built by the repo) and starts it without awaiting. */
  async startRun(ws: string, agentId: string): Promise<AgentEvalRun> {
    const list = await this.repo.listCases(ws, agentId);
    if (!list) throw new NotFoundError('Agent not found');
    if (list.cases.length === 0) throw new ValidationError(EMPTY_SET_MESSAGE);
    const queued = await this.repo.insertQueuedRun(ws, agentId);
    if (!queued) throw new NotFoundError('Agent not found');
    if (!queued.created) {
      throw new ConflictError('An eval run is already active for this agent', {
        active_run_id: queued.run.id,
      });
    }
    const runId = queued.run.id;
    void Promise.resolve()
      .then(() => this.runner.execute(runId))
      .catch((err) => this.onRunError(runId, err));
    return queued.run;
  }

  /** Marks queued/running runs left by a previous process as failed('interrupted'). */
  reapInterrupted(): Promise<number> {
    return this.repo.reapInterrupted();
  }

  listRuns(ws: string, agentId: string, limit = DEFAULT_RUN_LIMIT): Promise<AgentEvalRun[]> {
    return this.repo.listRuns(ws, agentId, limit);
  }

  async getRun(ws: string, runId: string): Promise<AgentEvalRunDetail> {
    const d = await this.repo.getRunDetail(ws, runId);
    if (!d) throw new NotFoundError('Eval run not found');
    return d;
  }

  async compare(ws: string, aId: string, bId: string): Promise<AgentEvalComparison> {
    const [a, b] = await Promise.all([this.repo.getRun(ws, aId), this.repo.getRun(ws, bId)]);
    if (!a || !b) throw new NotFoundError('Eval run not found');
    if (a.agent_id !== b.agent_id) {
      throw new ValidationError('Runs belong to different agents and cannot be compared');
    }
    if (!a.metrics || !b.metrics) {
      throw new ValidationError('Both runs must have metrics (completed) to be compared');
    }
    return { a, b };
  }

  dashboard(ws: string): Promise<AgentEvalDashboard> {
    return this.repo.dashboard(ws);
  }
}
