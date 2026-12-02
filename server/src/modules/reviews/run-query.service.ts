import type { RunResult } from '@devdigest/shared';
import { NotFoundError } from '../../platform/errors.js';
import type { RunQueryDeps } from './ports.js';

/**
 * Single-run read use case (`GET /runs/:id`): a run's status together with the
 * review it produced. `review` stays null until the run finished with a review
 * (running / failed / cancelled runs have none).
 */
export class RunQueryService {
  constructor(private deps: RunQueryDeps) {}

  async runResult(workspaceId: string, runId: string): Promise<RunResult> {
    const { runs } = this.deps;
    const run = await runs.getRunSummary(workspaceId, runId);
    if (!run) throw new NotFoundError('Run not found');
    const review = run.status === 'done' ? ((await runs.reviewForRun(runId)) ?? null) : null;
    return { run, review };
  }
}
