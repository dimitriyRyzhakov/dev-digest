import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  integer,
  jsonb,
  timestamp,
  doublePrecision,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { now } from './_shared';
import { workspaces } from './core';
import { agents } from './agents';
import { pullRequests } from './pulls';

// ============================================================ Eval / Conformance / Compose

export const evalCases = pgTable(
  'eval_cases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    ownerKind: text('owner_kind', { enum: ['skill', 'agent'] }).notNull(),
    ownerId: uuid('owner_id').notNull(),
    // Agent eval pipeline: the owning agent (nullable for safety; legacy rows use ownerId).
    agentId: uuid('agent_id').references(() => agents.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    inputDiff: text('input_diff'),
    inputFiles: jsonb('input_files'),
    inputMeta: jsonb('input_meta'),
    expectedOutput: jsonb('expected_output'),
    expectations: jsonb('expectations'),
    // Finding this case was promoted from. No FK: survives finding deletion.
    sourceFindingId: uuid('source_finding_id'),
    notes: text('notes'),
    createdAt: now(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    agentFindingUq: uniqueIndex('eval_cases_agent_source_finding_uq').on(t.agentId, t.sourceFindingId),
  }),
);

// Suite-level run (one row per "run all cases for an agent"). Per-case results live in eval_run_results.
export const evalRuns = pgTable(
  'eval_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    status: text('status', { enum: ['queued', 'running', 'completed', 'completed_with_errors', 'failed'] }).notNull(),
    failureReason: text('failure_reason'),
    startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    datasetVersion: integer('dataset_version').notNull(),
    configVersion: integer('config_version').notNull(),
    configSnapshot: jsonb('config_snapshot').notNull(),
    // Internal: wrapped skill bodies etc. Never returned by list endpoints.
    engineSnapshot: jsonb('engine_snapshot').notNull(),
    casesSnapshot: jsonb('cases_snapshot').notNull(),
    progressDone: integer('progress_done').notNull().default(0),
    progressTotal: integer('progress_total').notNull().default(0),
    // Metrics: null = not applicable.
    recall: doublePrecision('recall'),
    precision: doublePrecision('precision'),
    groundingPassRate: doublePrecision('grounding_pass_rate'),
    invalidCitations: integer('invalid_citations').notNull().default(0),
    unlabeled: integer('unlabeled').notNull().default(0),
    casesPassed: integer('cases_passed').notNull().default(0),
    casesScored: integer('cases_scored').notNull().default(0),
    casesErrored: integer('cases_errored').notNull().default(0),
    durationMs: integer('duration_ms'),
    costUsd: doublePrecision('cost_usd'),
  },
  (t) => ({
    agentStartedIdx: index('eval_runs_agent_started_idx').on(t.agentId, t.startedAt.desc()),
    // At most one active run per agent.
    activeUq: uniqueIndex('eval_runs_agent_active_uq')
      .on(t.agentId)
      .where(sql`status in ('queued','running')`),
  }),
);

export const evalRunResults = pgTable(
  'eval_run_results',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id')
      .notNull()
      .references(() => evalRuns.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    caseId: uuid('case_id').notNull(),
    caseName: text('case_name').notNull(),
    outcome: text('outcome', { enum: ['passed', 'failed', 'errored'] }).notNull(),
    error: text('error'),
    matched: jsonb('matched'),
    missed: jsonb('missed'),
    violated: jsonb('violated'),
    findings: jsonb('findings'),
    dropped: jsonb('dropped'),
    tokensIn: integer('tokens_in'),
    tokensOut: integer('tokens_out'),
    costUsd: doublePrecision('cost_usd'),
    durationMs: integer('duration_ms'),
  },
  (t) => ({ runIdx: index('eval_run_results_run_idx').on(t.runId) }),
);

export const conformanceChecks = pgTable('conformance_checks', {
  id: uuid('id').primaryKey().defaultRandom(),
  prId: uuid('pr_id')
    .notNull()
    .references(() => pullRequests.id, { onDelete: 'cascade' }),
  specId: text('spec_id').notNull(),
  completenessPct: doublePrecision('completeness_pct'),
  items: jsonb('items'),
});

export const composedReviews = pgTable('composed_reviews', {
  id: uuid('id').primaryKey().defaultRandom(),
  prId: uuid('pr_id')
    .notNull()
    .references(() => pullRequests.id, { onDelete: 'cascade' }),
  body: text('body').notNull(),
  verdict: text('verdict'),
  postedAt: timestamp('posted_at', { withTimezone: true }),
  githubReviewId: text('github_review_id'),
});
