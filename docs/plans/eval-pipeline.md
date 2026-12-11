# Implementation Plan: Eval Pipeline (L06)

## Overview

Turn triaged findings (accepted → `must_find`, dismissed → `must_not_flag`) into a curated,
versioned per-agent regression set stored next to findings; run an agent on its whole set as one
**eval run** that freezes a case + config snapshot; score it mechanically (file + overlapping line
range, grounded findings only, zero LLM calls) into recall / precision / grounding pass rate /
invalid citations / unlabeled / cases passed / cost; and show history, deltas, a two-run compare
and an Eval Dashboard. Ships a model-free `pnpm verify:l06`. Sourced from
`specs/eval-pipeline.md` (SPEC-2026-12-10-eval-pipeline, approved). Unrelated to the top-level
`evals/` package, which no task touches.

## Execution mode

**multi-agent (parallel)** — chosen by the caller; executed by `/run-plan` with `implementer`
agents on one branch, **no test-writer pass**: every task writes the tests listed in its own
Acceptance. Concurrent tasks have non-overlapping `Owned paths`; shared files (barrels,
`eval.json`, `modules/index.ts`, `errors.ts`) have exactly one owner.

## Requirements (verified)

Restated from the spec's 43 EARS criteria (traceability table at the end):

- **Drafts from findings (AC-1..7):** accepted → `must_find` draft, dismissed → `must_not_flag`
  draft labelled as draft; latest triage timestamp wins on re-triage; nothing persisted until Save
  (cancel discards); button disabled with explanation while untriaged; owner agent pre-selected from
  the review, else must be chosen; 4xx "the cited file has no diff to replay" when the file has no
  patch; duplicate (same finding, same agent) → conflict with existing case id.
- **Cases (AC-8..13):** Evals tab case list (name, `must_find`/`must_not_flag` counts, last outcome
  incl. `never_run`); case view (input read-only when from a finding); save validation (name, diff
  non-empty, ≥1 expectation, file in diff, 1 ≤ start ≤ end, no cross-kind overlap on same file,
  ≤1 MB diff, ≤50 expectations) with per-field errors; raw-JSON validity indicator; dataset version
  +1 per create/edit/delete; manual create.
- **Runs (AC-14..23):** queued run with frozen cases + dataset version + config version + config
  snapshot, async response; snapshot-only execution; progress done/total; refuse empty set (4xx) and
  concurrent run (conflict with active id); per-case grounded/dropped/tokens/cost/duration/outcome;
  per-case error → `errored`, run `completed_with_errors`; all-errored or cannot start → `failed`
  with reason, no metrics; boot marks orphaned runs `failed` "interrupted"; no product side effects.
- **Scoring (AC-24..30):** pure, no LLM; closed-range overlap match; `must_not_flag` hit lowers
  precision + fails case; unlabeled excluded from precision and counted; grounding from engine gate;
  zero denominator → not applicable; deterministic.
- **Results (AC-31..38):** run metrics + versions + model + cost + status; latest-vs-previous deltas;
  history newest first with all statuses; compare two runs (values, deltas, versions, prompt line
  diff, skill-list diff); dataset-version warning; compare only same agent + both with metrics;
  sidebar Eval Dashboard (agents with ≥1 case, latest metrics, trend, recent runs); per-agent view.
- **Dataset & verification (AC-39..42):** idempotent seed ≥8 Security Reviewer cases (≥2 with
  `must_not_flag`, ≥4 with `must_find`); server/client eval contracts identical; `pnpm verify:l06`
  model-free, exit 0 only if all pass; Docker-gated integration check skipped (not failed) without
  Docker.
- **Sensitivity (AC-43):** three runs differing only in system prompt; ≥1 metric differs between
  baseline and bad prompt. Manual, real model — see Q3.
- **Non-functional:** start-run < 1 s (fire-and-forget); scoring 50×50 < 100 ms; history/dashboard
  < 1 s at 200 runs/agent; workspace scoping (foreign ids → 404); no mass assignment; WCAG 2.1 AA
  (deltas/pass-fail by text+sign, keyboard-operable selection); strings from the eval bundle.

## Codebase verification (spec claims vs. code)

- **CONFIRMED — eval tables exist but nothing reads/writes them.** `server/src/db/schema/eval.ts`
  defines `eval_cases` (`owner_kind`, `owner_id` with **no FK**, `input_diff`, `input_meta`,
  `expected_output`, `notes`; no timestamps) and `eval_runs` (per-case: `case_id NOT NULL` FK,
  `ran_at`, `actual_output`, `pass`, `recall`, `precision`, `citation_accuracy`, `duration_ms`,
  `cost_usd`). Grep of `server/src` finds no reader/writer outside the schema and migrations.
  **User decision:** keep the brief's names — reshape the empty `eval_runs` stub into the
  suite-level run table and add `eval_run_results` for per-case results (filling the stub, not
  removing it; T2 updates `gotchas.md` + `architecture.md` wording).
- **CONFIRMED — contract name collisions.** `knowledge.ts` exports `EvalPerTrace`, `EvalRun`,
  `EvalOwnerKind`, `EvalCase`; `eval-ci.ts` exports `EvalCaseInput`, `EvalRunRecord`,
  `EvalRunResult`, `EvalTrendPoint`, `EvalDashboard`. New contracts use the `AgentEval*` /
  `EvalExpectation*` prefix (grep confirms none exist).
- **CONFIRMED — client and server contract copies are separate and already drift** (server uses
  `.js` import suffixes, client none; `adapters.ts` content differs). The new file imports **only
  `zod`** so both copies can be byte-identical.
- **CONFIRMED — engine output has everything scoring needs.** `reviewPullRequest`
  (`reviewer-core/src/review/run.ts:128`) returns `review.findings` (grounded), `dropped:
  {finding, reason}[]`, `tokensIn`, `tokensOut`, `costUsd: number | null`. Inputs accept
  `systemPrompt`, `model`, `diff: UnifiedDiff`, `llm`, `strategy`, `skills`, `prDescription`,
  `task`. No reviewer-core change needed.
- **CONFIRMED — diff tooling.** `parseUnifiedDiff` (`server/src/adapters/git/diff-parser.ts:14`) is
  pure; `diffFromPrFiles` (`server/src/modules/reviews/diff-loader.ts`) shows the
  `diff --git / --- / +++ / patch` reconstruction from `pr_files.patch` (`schema/pulls.ts`).
- **CONFIRMED — triage + agent data.** `findings.accepted_at` / `dismissed_at`
  (`schema/reviews.ts:44-45`), `reviews.agent_id` nullable. `agents.version` auto-bumps on config
  change; `AgentsRepository.getById(workspaceId,id)` and `linkedSkills(agentId)` (ordered, with
  skill row incl. `version`, `enabled`, `source`, `body`) exist (`modules/agents/repository.ts`).
- **CONFIRMED — skill-body untrusted wrapping lives in the server**, inline in
  `modules/reviews/run-executor.ts` (~line 297: `imported_url`/`community` bodies wrapped in
  `<untrusted source=…>`), not in reviewer-core. The eval runner must apply the same wrapping (T9).
- **CONFIRMED — no 409 error class.** `server/src/platform/errors.ts` has `AppError`,
  `NotFoundError` (404), `ValidationError` (422), `ExternalServiceError`, `ConfigError`. The global
  handler in `app.ts` serialises `{ error: { code, message, details } }`; client `ApiError` exposes
  `status`, `code`, `details` (`client/src/lib/api.ts`).
- **GAP — global `bodyLimit: 1_048_576`** (`server/src/app.ts`): a 1 MB diff inside JSON exceeds it.
  Case create/update routes need a route-level `bodyLimit` (2 MB) (T11).
- **GAP — no per-review timeout exists to "inherit"**: `run-executor.ts` calls `reviewPullRequest`
  without `withTimeout`. Plan wraps each case in `withTimeout` (`platform/resilience.ts:13`) with
  120 s (the `JobRunner` default) — Q2.
- **CONFIRMED — boot reaping precedent**: `app.ts` awaits `ReviewService.reapStaleRuns()` in a
  try/catch before listening. The eval reaper runs in the evals plugin registration (no `app.ts`
  edit), same non-fatal try/catch (no-DB route smoke tests call `buildApp`).
- **CONFIRMED — test infra.** `server/test/helpers/pg.ts` (`startPg`, `dockerAvailable`,
  migrations applied) + `describe.skip` gating; `MockLLMProvider` returns one fixed fixture →
  model-free runner tests need a local prompt-aware stub `LLMProvider`.
- **CONFIRMED — baselines.** `cd server && pnpm typecheck` = 9 errors, all in
  `src/modules/reviews/repository/run.repo.severity.test.ts` (TS18048). `cd client && pnpm
  typecheck` = 7 errors (6 stale `.next/types/**`, 1 `OverviewTab.tsx`) — client tasks must add
  none. `@testing-library/user-event` is **absent** in client → `fireEvent`.
- **CONFIRMED — client UI hooks.** `/eval` already maps to nav key `eval`
  (`components/app-shell/helpers.ts:36`) and `shell.json` has `"eval": "Eval Dashboard"`, but
  `client/src/vendor/ui/nav.ts` has no item and `client/src/app/eval/` does not exist.
  `agents.json` has `editor.tabs.evals`; `AgentEditor/constants.ts` `TABS` lacks it.
  `eval.json` exists (84 lines) but lacks keys for grounding, unlabeled, compare, drafts, statuses.
  `@devdigest/ui` charts: `MetricCard`, `Sparkline`, `LineChart`, `ProgressBar` exist.
- **CONFIRMED — migrations.** Last is `0011_loud_banshee` with `meta/0011_snapshot.json` present
  (0010 snapshot missing but no longer the diff base). drizzle config `strict: true` (affects
  `push` confirmations; `generate` only prompts on drop+add ambiguity in one diff).
- **CONFIRMED — agents counter is safe to add.** `AgentRow = typeof agents.$inferSelect`
  (`db/rows.ts:12`); the only literal row builder is the untyped `agentRow()` in
  `modules/agents/attached-docs.test.ts`, and `AgentsRepository.update` bumps `version` only via
  its own `isConfigChange` path — a direct counter update from the evals repository never bumps
  the agent config version.

## Open questions & recommendations

- Q1 (**resolved by user**): table names follow the brief — `eval_cases` (extended), `eval_runs`
  (reshaped into the suite-level run), new `eval_run_results`. No `agent_eval_*` tables.
  `eval_cases.expected_output`/`input_files` stay (unused, nullable). Dataset version = counter
  column `agents.eval_dataset_version` (no `eval_datasets` table): one atomic `UPDATE … SET
  n = n + 1 RETURNING` in the case-mutation transaction needs no 1:1 table.
- Q2: Per-case timeout? → default: `withTimeout(…, 120_000)`; timeout → case `errored`
  ("timeout").
- Q3: AC-43's observable is "the results table in the spec filled". Filling it is a spec edit by a
  human with provider credentials; implementers cannot do it. → default: T22 ships a CLI that runs
  the 3 steps and prints the table rows; the user executes it and pastes the rows. A model-free
  sensitivity test (T9) proves metrics react predictably without a model.
- Q4: "All new UI strings come from the existing eval message bundle" → default: extend
  `client/messages/en/eval.json` (single owner T4); the agent-tab label reuses existing
  `agents.json` `editor.tabs.evals`; sidebar label reuses `shell.json` `eval`.
- Rec: PR title goes into the wrapped `prDescription` (`"<title>\n\n<body>"`), not into the trusted
  `task` line, so all case input text passes through `wrapUntrusted`.
- Rec: enforce AC-7 and AC-18 in the DB (unique index; partial unique index on active runs) so
  races cannot bypass the service checks.

## Affected modules & contracts

- **server — new module `modules/evals/`**: `scoring.ts`, `validation.ts`, `draft.ts`
  (pure), `repository.ts` (Drizzle), `runner.ts` + `service.ts` (application), `routes.ts`
  (presentation), `constants.ts`. Registered in `modules/index.ts`.
- **server — DB**: `eval_cases` extended; `eval_runs` reshaped (per-case columns dropped, run
  columns added); new `eval_run_results`; counter `agents.eval_dataset_version`. Two generated
  migrations: `0012_*` (drops only) and `0013_*` (adds only).
- **server — platform**: `ConflictError` (409) added to `errors.ts`.
- **server — seed**: new `db/seed-eval.ts`, one call from `db/seed.ts`.
- **server — reviews**: extract skill-body wrapping to `modules/_shared/skill-prompt.ts`, reused
  by `run-executor.ts` (behaviour unchanged).
- **client**: hooks `lib/hooks/evals.ts`; shared `components/eval/*`; `components/EvalCaseEditor/`;
  FindingCard button; AgentEditor Evals tab; `app/eval/` pages; nav item; `eval.json` keys.
- **e2e**: one new flow spec.
- **reviewer-core**: unchanged.
- **Contracts**: NEW `server/src/vendor/shared/contracts/eval-pipeline.ts` + identical
  `client/src/vendor/shared/contracts/eval-pipeline.ts`, one barrel line each. No existing contract
  file is edited.

## Architecture changes

- Contract (domain) `eval-pipeline.ts`: `EvalExpectationKind`, `EvalExpectation`,
  `EvalCaseOutcome` (`passed|failed|errored|never_run`), `AgentEvalCaseInput`, `AgentEvalCase`
  (+ `last_outcome`, `source_link?: {repo_id, pr_number} | null`), `AgentEvalCaseList`
  (`dataset_version`, `cases`), `AgentEvalCaseDraft`, `AgentEvalRunStatus`,
  `AgentEvalConfigSnapshot`, `AgentEvalMetrics` (optional = not applicable), `AgentEvalRun`,
  `AgentEvalCaseResult`, `AgentEvalRunDetail` (run + results), `AgentEvalComparison`,
  `AgentEvalDashboard`; constants `EVAL_MAX_DIFF_BYTES = 1_048_576`, `EVAL_MAX_EXPECTATIONS = 50`.
- Schema (`schema/eval.ts`, `schema/agents.ts`):
  `eval_cases` += `agent_id uuid FK agents ON DELETE CASCADE` (nullable for safety),
  `expectations jsonb`, `source_finding_id uuid` (no FK — survives finding deletion), `created_at`,
  `updated_at` (defaults); unique index `(agent_id, source_finding_id)`.
  `eval_runs` (reshaped): **drop** `case_id` (+ its FK), `ran_at`, `actual_output`, `pass`,
  `citation_accuracy`; **keep** `id`, `recall`, `precision` (nullable = not applicable),
  `duration_ms`, `cost_usd`; **add** `workspace_id` FK, `agent_id` FK cascade, `status`,
  `failure_reason`, `started_at`, `finished_at`, `dataset_version`, `config_version`,
  `config_snapshot jsonb`, `engine_snapshot jsonb` (internal: wrapped skill bodies),
  `cases_snapshot jsonb`, `progress_done`, `progress_total`, `grounding_pass_rate`,
  `invalid_citations`, `unlabeled`, `cases_passed`, `cases_scored`, `cases_errored`; index
  `(agent_id, started_at desc)`; partial unique index on `agent_id` `WHERE status IN
  ('queued','running')`. New `eval_run_results(id, run_id FK eval_runs cascade, position, case_id,
  case_name, outcome, error, matched, missed, violated, findings, dropped jsonb, tokens_in,
  tokens_out, cost_usd, duration_ms)`; index `run_id`. `agents` += `eval_dataset_version integer
  NOT NULL DEFAULT 0`.
- Routes (`modules/evals/routes.ts`, all workspace-scoped):
  `GET|POST /agents/:id/eval-cases`, `GET|PUT|DELETE /eval-cases/:id`,
  `GET /findings/:id/eval-draft?agent_id=`, `POST /agents/:id/eval-runs` (202),
  `GET /agents/:id/eval-runs?limit=` (≤200, newest first, no snapshot columns),
  `GET /eval-runs/:id` (detail + results), `GET /eval-runs/compare?a=&b=`, `GET /eval/dashboard`.
- Execution: service creates the run row (`queued`) and returns; `void runner.execute(runId)
  .catch(...)` (pattern from `reviews/service.ts:133`); runner reads only the run's snapshots,
  polling-based progress (no SSE).

## Phased tasks

Common for every server task: `cd server && pnpm typecheck` shows no errors outside the 9-error
baseline file (0 after T3), and `pnpm exec vitest run --exclude '**/*.it.test.ts'` is green.
Common for every client task: `cd client && pnpm typecheck` adds no errors to the 7-error baseline,
and `pnpm test` is green. Every task reads its module's `insights/INSIGHTS.md` first.

### Phase 1 — Foundations (T1–T4 run concurrently)

- **T1 — Eval contracts (server + client copies)**
  - **Action:** Create `contracts/eval-pipeline.ts` with the shapes listed in Architecture changes
    (snake_case, `nullish()` for optional DTO fields, Expectation refine `start_line ≤ end_line`,
    ints ≥ 1; `AgentEvalCaseInput` uses `.strict()`, `name.min(1)`, `input_diff.min(1)`,
    `expectations.min(1).max(EVAL_MAX_EXPECTATIONS)`). Import **only** `zod`. Copy byte-identical to
    the client. Add one barrel line to each `index.ts` (server `'./contracts/eval-pipeline.js'`,
    client `'./contracts/eval-pipeline'`).
  - **Module:** server + client · **Type:** backend
  - **Skills to use:** zod, typescript-expert, onion-architecture
  - **Owned paths:** `server/src/vendor/shared/contracts/eval-pipeline.ts`,
    `server/src/vendor/shared/index.ts`, `client/src/vendor/shared/contracts/eval-pipeline.ts`,
    `client/src/vendor/shared/index.ts`
  - **Depends-on:** none
  - **Known gotchas:** do not reuse `EvalCase`/`EvalRun`/`EvalCaseInput`/`EvalRunRecord`/
    `EvalRunResult`/`EvalPerTrace`/`EvalTrendPoint`/`EvalDashboard`/`EvalOwnerKind`; client barrel
    must not use `.js`; Edit tool may insert curly quotes — re-check with typecheck.
  - **Acceptance:** `cmp server/src/vendor/shared/contracts/eval-pipeline.ts
    client/src/vendor/shared/contracts/eval-pipeline.ts` exits 0; both typechecks clean of new
    errors; writes `server/src/vendor/shared/contracts/eval-pipeline.test.ts` (expectation refine
    rejects `start>end` and `0`; input rejects unknown key `id`/`dataset_version`; 51 expectations
    rejected).

- **T2 — Schema + two-step migration + doc wording**
  - **Action:** Two generate steps so no single diff mixes drops and adds (drizzle-kit only asks
    the interactive rename question in that case). **Step A (drops only):** in `schema/eval.ts`
    remove from `evalRuns` the `caseId`, `ranAt`, `actualOutput`, `pass`, `citationAccuracy`
    columns; change nothing else; run `cd server && pnpm db:generate --name eval_runs_drop_per_case
    < /dev/null`; check `0012_*.sql` contains only `ALTER TABLE "eval_runs" DROP CONSTRAINT` /
    `DROP COLUMN` statements. **Step B (adds only):** add the run columns + indexes to `evalRuns`,
    the new columns + unique index to `evalCases`, new `evalRunResults` table, and
    `evalDatasetVersion` to `agents` (`schema/agents.ts`); add `evalRunResults` to the `schema`
    object in `schema.ts`; run `pnpm db:generate --name eval_pipeline < /dev/null`; check
    `0013_*.sql` has no `DROP`/`RENAME`. If Docker Postgres is up, `pnpm db:migrate`. Update
    `server/insights/gotchas.md` (stub rule: "filled by L06: `eval_cases`, `eval_runs`,
    `eval_run_results` are live; do not delete") and the active/future table lists in
    `server/docs/architecture.md`.
  - **Module:** server · **Type:** backend
  - **Skills to use:** drizzle-orm-patterns, postgresql-table-design
  - **Owned paths:** `server/src/db/schema/eval.ts`, `server/src/db/schema/agents.ts`,
    `server/src/db/schema.ts`, `server/src/db/migrations/0012_*.sql`,
    `server/src/db/migrations/0013_*.sql`, `server/src/db/migrations/meta/0012_snapshot.json`,
    `server/src/db/migrations/meta/0013_snapshot.json`,
    `server/src/db/migrations/meta/_journal.json`, `server/insights/gotchas.md`,
    `server/docs/architecture.md`
  - **Depends-on:** none
  - **Known gotchas:** a prompt hangs the agent — if either generate blocks or prints "created or
    renamed", kill it, revert that step's generated files, and re-split. Do not run Step B before
    Step A's files exist. Generate may re-emit already-applied columns if a snapshot is missing
    (INSIGHTS) — strip any non-eval/non-`eval_dataset_version` statement. Never edit 0000–0011.
    `ADD COLUMN … NOT NULL` without default on `eval_runs` is safe only because the table is empty
    (zero writers verified) — keep it that way. Partial unique index via
    `uniqueIndex(...).on(t.agentId).where(sql\`status in ('queued','running')\`)`.
  - **Acceptance:** exactly two new migrations + snapshots + journal entries; `grep -vE
    'DROP (COLUMN|CONSTRAINT)|statement-breakpoint|^\s*$' server/src/db/migrations/0012_*.sql`
    prints nothing; `grep -E 'DROP|RENAME' server/src/db/migrations/0013_*.sql` prints nothing;
    typecheck clean; migrations applied on a fresh DB is proven by T18 (AC-42).

- **T3 — Platform prerequisites**
  - **Action:** Add `ConflictError extends AppError` (`'conflict'`, 409, `details`) to
    `errors.ts`. Fix the 9 TS18048 errors in `run.repo.severity.test.ts` minimally (guard/assert
    `result` defined, no behaviour change).
  - **Module:** server · **Type:** backend
  - **Skills to use:** typescript-expert, onion-architecture
  - **Owned paths:** `server/src/platform/errors.ts`,
    `server/src/modules/reviews/repository/run.repo.severity.test.ts`
  - **Depends-on:** none
  - **Known gotchas:** keep `ValidationError` = 422 (spec "4xx" satisfied).
  - **Acceptance:** `cd server && pnpm typecheck` → 0 errors; that test file still passes; writes
    `server/src/platform/errors.test.ts` (ConflictError → statusCode 409, code `conflict`, details
    preserved).

- **T4 — Eval i18n bundle**
  - **Action:** Extend `client/messages/en/eval.json` (keep existing keys) with sub-objects:
    `finding` (turnIntoCase, mustTriageFirst, noDiffToReplay), `caseEditor` (+ draftBadge,
    mustFind, mustNotFlag, agentLabel, chooseAgent, sourceFinding, sourceUnavailable,
    readOnlyInput, notes, cancel, existingCase, openExisting, fieldErrors.*, expectationsJson),
    `evalsTab` (+ runAll, runDisabledEmpty, activeRun, progress, lastOutcome.*), `metrics` (recall,
    precision, groundingPassRate, invalidCitations, unlabeled, casesPassed, cost, duration,
    notApplicable "—", deltaUp/deltaDown/deltaFlat with sign text), `status`
    (queued/running/completed/completed_with_errors/failed + interrupted), `outcome`
    (passed/failed/errored/never_run), `history` (columns, select, compare, compareDisabled),
    `compare` (title, datasetMismatchWarning, promptDiff, skillsDiff, configVersion,
    datasetVersion, model), `runDetail` (matched/missed/violated/dropped/error),
    `dashboard` (+ agentsHeading, recentRuns, trend, empty, selectAgent).
  - **Module:** client · **Type:** ui
  - **Skills to use:** frontend-architecture
  - **Owned paths:** `client/messages/en/eval.json`
  - **Depends-on:** none
  - **Known gotchas:** namespaces auto-load from `messages/en/*.json`; missing keys render the key
    string silently. This is the **only** task that edits `eval.json`; later tasks needing a key not
    listed report it instead of editing.
  - **Acceptance:** `node -e "JSON.parse(require('fs').readFileSync('client/messages/en/eval.json'))"`
    exits 0; all pre-existing keys still present (`git diff` shows additions only).

### Phase 2 — Pure logic + client data layer (T5, T6, T7, T8 concurrently)

- **T5 — Mechanical scoring**
  - **Action:** `modules/evals/scoring.ts`: `overlaps(a,b)` (closed ranges, same file),
    `scoreCase(snapshotCase, grounded, dropped)` → outcome + matched/missed/violated + counts
    (tp findings, must_not_flag hits, unlabeled), `aggregateRun(caseScores, errored)` →
    `AgentEvalMetrics` + cost (unknown if any case cost null). Zero imports except contract types.
  - **Module:** server · **Type:** core
  - **Skills to use:** typescript-expert, onion-architecture
  - **Owned paths:** `server/src/modules/evals/scoring.ts`,
    `server/src/modules/evals/scoring.test.ts`
  - **Depends-on:** T1
  - **Known gotchas:** precision numerator counts **findings** matching any `must_find` (duplicates
    count); recall counts each expectation once; errored cases excluded from every denominator.
  - **Acceptance:** `scoring.test.ts` covers: `[10,12]`vs`[12,20]` match, `[10,11]`vs`[12,20]` no
    match, different file no match (AC-25); precision drops from 1 when a `must_not_flag` hit is added
    and the case fails (AC-26); unlabeled excluded + counted (AC-27); dropped finding on a
    `must_find` line is not a match but is an invalid citation (AC-28); recall/precision/grounding
    `undefined` on zero denominators (AC-29); same input scored twice deep-equal (AC-30); 50 cases ×
    50 findings scored in < 100 ms; module has no `LLMProvider` import (AC-24, asserted by reading the
    source in the test).

- **T6 — Case validation + draft builder (pure)**
  - **Action:** `validation.ts`: `validateCase(input)` → `{ path, message }[]` (all AC-10 rules +
    byte length ≤ `EVAL_MAX_DIFF_BYTES`; files from `parseUnifiedDiff`). `draft.ts`:
    `buildDraft({finding, review, pr, prFiles})` → draft or `{ error: 'no_patch' }`: kind from the
    later of `accepted_at`/`dismissed_at` (neither → `'untriaged'` error), diff rebuilt from all
    files with a patch (`diff --git`/`---`/`+++`/patch), meta `{title, body}`, descriptive fields,
    name slug from title, `agent_id` from review.
  - **Module:** server · **Type:** backend
  - **Skills to use:** zod, typescript-expert, onion-architecture
  - **Owned paths:** `server/src/modules/evals/validation.ts`,
    `server/src/modules/evals/draft.ts`, `server/src/modules/evals/constants.ts`,
    `server/src/modules/evals/validation.test.ts`, `server/src/modules/evals/draft.test.ts`
  - **Depends-on:** T1
  - **Known gotchas:** use `Buffer.byteLength(diff,'utf8')`, not `.length`; file match must use the
    parser's new-side path so it agrees with the grounding gate.
  - **Acceptance:** tests: each AC-10 rule produces an error at the right path (empty name, empty
    diff, 0 expectations, file not in diff, start>end, line 0, cross-kind overlap, >1 MB, >50);
    valid input → `[]`; draft accepted → `must_find`, dismissed → `must_not_flag`, both set → later
    wins (AC-1/2); cited file without patch → `no_patch` (AC-6); review without agent → no
    `agent_id` (AC-5).

- **T7 — Client eval hooks**
  - **Action:** `lib/hooks/evals.ts`: `useEvalCases(agentId)`, `useEvalCase(id)`,
    `useEvalDraft(findingId, agentId?)` (enabled only when requested), `useCreateEvalCase`,
    `useUpdateEvalCase`, `useDeleteEvalCase`, `useStartEvalRun`, `useEvalRuns(agentId)` and
    `useEvalRun(id)` with `refetchInterval` 2 s while any run is `queued|running`,
    `useEvalComparison(a,b)`, `useEvalDashboard()`; invalidate cases/runs/dashboard on mutations.
    Export from `lib/hooks/index.ts`. Pure `isActiveRun`/`pollInterval` helpers exported.
  - **Module:** client · **Type:** ui
  - **Skills to use:** react-best-practices, frontend-architecture, typescript-expert
  - **Owned paths:** `client/src/lib/hooks/evals.ts`, `client/src/lib/hooks/evals.test.ts`,
    `client/src/lib/hooks/index.ts`
  - **Depends-on:** T1
  - **Known gotchas:** client `@devdigest/shared` resolves to the client copy; use `api.get/post/
    put/del`; `fetch` is globally mocked in tests.
  - **Acceptance:** `evals.test.ts`: `pollInterval` returns 2000 when a run is queued/running and
    `false` otherwise (AC-16); `useStartEvalRun` posts to `/agents/:id/eval-runs` (mocked fetch,
    `renderHook` with QueryClientProvider).

- **T8 — Eval UI primitives: helpers + metric cards**
  - **Action:** `components/eval/helpers.ts`: `formatPct` (undefined → "—"), `formatDelta`
    (signed points + ↑/↓ text), `latestTwoCompleted(runs)`, `canCompare(selected)` (exactly 2, same
    agent, both with metrics), `datasetMismatch(a,b)`, `lineDiff(a,b)` (LCS, returns
    `{type:'same'|'add'|'del', text}[]`), `skillListDiff`. `components/eval/MetricCards/` (recall,
    precision, grounding, invalid citations, unlabeled, cases passed `k/n`, cost, optional delta per
    card, uses `MetricCard`), `components/eval/RunStatusBadge/` (status text + icon, not colour only).
  - **Module:** client · **Type:** ui
  - **Skills to use:** react-best-practices, frontend-architecture, react-testing-library
  - **Owned paths:** `client/src/components/eval/helpers.ts`,
    `client/src/components/eval/helpers.test.ts`, `client/src/components/eval/MetricCards/`,
    `client/src/components/eval/RunStatusBadge/`
  - **Depends-on:** T1, T4
  - **Known gotchas:** `{count && …}` renders `0` — use `> 0`; check `icons.tsx` before choosing an
    icon (no `AlertCircle`, `BookOpen`); `@/` alias for deep imports.
  - **Acceptance:** `helpers.test.ts`: "—" for undefined (AC-29 UI), `+4 pt ↑`/`−3 pt ↓` (AC-32),
    `canCompare` false for 1 or 3 runs, different agents, or a failed run (AC-36), mismatch true on
    different dataset versions (AC-35), `lineDiff` marks added/removed lines; `MetricCards.test.tsx`
    renders all AC-31 metrics with "—" for a missing precision.

### Phase 3 — Runner, repository, client shared views (T9, T11, T12 concurrently; T10 after T9)

- **T9 — Eval runner (application) + skill-prompt extraction**
  - **Action:** Extract the skill-body wrapping from `run-executor.ts` into
    `modules/_shared/skill-prompt.ts` (`skillBodyForPrompt(skill)`); make `run-executor.ts` call it
    (no behaviour change). `modules/evals/runner.ts`: `EvalRunner` with an injected `EvalRunStore`
    interface (load run snapshot, set status, record case result, bump progress, finalize) and an
    LLM resolver `(provider) => Promise<LLMProvider>`; `execute(runId)`: resolve LLM (throw →
    `failed` + reason, AC-21); mark `running`; for each snapshot case sequentially:
    `withTimeout(reviewPullRequest({systemPrompt, model, strategy, skills, diff:
    parseUnifiedDiff(input_diff), prDescription: title+body, task: EVAL_TASK_LINE, llm}), 120_000)`;
    on error record `errored`; otherwise `scoreCase`; record result + progress. Finalize with
    `aggregateRun`: all errored → `failed`; some → `completed_with_errors`; else `completed`.
  - **Module:** server · **Type:** backend
  - **Skills to use:** onion-architecture, typescript-expert, security
  - **Owned paths:** `server/src/modules/evals/runner.ts`,
    `server/src/modules/evals/runner.test.ts`, `server/src/modules/evals/sensitivity.test.ts`,
    `server/src/modules/evals/test-stubs.ts`, `server/src/modules/_shared/skill-prompt.ts`,
    `server/src/modules/reviews/run-executor.ts`
  - **Depends-on:** T1, T5, T6
  - **Known gotchas:** never write reviews/findings/agent_runs/traces/memory (AC-23); never build a
    prompt or wrap untrusted text yourself beyond `skillBodyForPrompt` — reviewer-core wraps
    `prDescription`/diff; `RunLogger` has no `warn`; `Logger` type is exported from
    `reviews/run-executor.ts`. `MockLLMProvider` is single-fixture → `test-stubs.ts` defines a
    prompt-aware `StubLLMProvider` (findings chosen by system-prompt markers, optional per-case
    failure, `armed` flag that throws when set) and an in-memory `EvalRunStore`.
  - **Acceptance:** `runner.test.ts`: mutating the in-memory store's live cases/agent after start
    leaves results identical (AC-15); one case failing → that case `errored`, others scored, run
    `completed_with_errors`, errored excluded from denominators (AC-20); all fail / LLM resolver
    throws → `failed` with reason and no metrics (AC-21); stub `armed` during scoring (runner accepts
    an injectable `score` fn wrapper) never throws (AC-24); store receives no product writes (AC-23).
    `sensitivity.test.ts`: baseline vs "flag everything" prompt → precision drops / unlabeled rises;
    "report nothing" → recall 0, precision undefined (model-free AC-43 support). Existing
    `reviews` unit tests still green (`project-context-injection.test.ts`).

- **T10 — Evals repository (infrastructure)**
  - **Action:** `modules/evals/repository.ts` (all queries workspace-scoped): case list (with
    `last_outcome` from the latest run in `completed|completed_with_errors`, else `never_run`;
    `source_link` via left join findings→reviews→pull_requests), get/insert/update/delete case each
    in a transaction that runs `UPDATE agents SET eval_dataset_version = eval_dataset_version + 1
    … RETURNING` (AC-12) and sets `owner_kind='agent'`,
    `owner_id=agent_id`; finding-with-review+PR+pr_files lookup; `insertQueuedRun` (catch unique
    violation `23505` on the active-run index → return active run), progress/status/result/finalize
    writes into `eval_runs` / `eval_run_results`, `listRuns(agentId, limit)` without snapshot
    columns, run detail with results, dashboard
    aggregates, `reapInterrupted()` (queued|running → failed "interrupted"). Implements
    `EvalRunStore` from T9 via an adapter object or `implements`.
  - **Module:** server · **Type:** backend
  - **Skills to use:** drizzle-orm-patterns, postgresql-table-design, onion-architecture
  - **Owned paths:** `server/src/modules/evals/repository.ts`
  - **Depends-on:** T1, T2, T9
  - **Known gotchas:** `$inferSelect` types never leave the file — map to contract DTOs; import
    `sql` explicitly; `selectDistinctOn` requires matching first `orderBy`; avoid N+1 for dashboard
    (one query for agents with ≥1 case, one for their last N runs).
  - **Known gotchas (cont.):** never update `agents` through `AgentsRepository.update` (that
    bumps the config version) — a targeted `.set({ evalDatasetVersion: sql\`… + 1\` })` only.
  - **Acceptance:** typecheck clean; behaviour verified by T18 (AC-7, 12, 18, 22, 33, 39).

- **T11 — Shared eval views: history, compare, run detail, trend**
  - **Action:** `components/eval/RunHistory/` (table newest first: status badge, model, config v,
    dataset v, metrics, cost, duration, progress bar for active runs; keyboard-operable checkboxes;
    Compare button disabled unless `canCompare`; row click opens detail),
    `components/eval/CompareRuns/` (both values + delta per metric and cost, versions/models,
    dataset-mismatch warning, prompt line diff and skill-list diff rendered as plain text `<pre>`),
    `components/eval/RunDetail/` (per-case outcome, matched/missed/violated, grounded + dropped with
    reason, tokens, cost, duration, error), `components/eval/TrendChart/` (wraps `LineChart`, recall/
    precision/grounding over completed runs).
  - **Module:** client · **Type:** ui
  - **Skills to use:** react-best-practices, frontend-architecture, react-testing-library, security
  - **Owned paths:** `client/src/components/eval/RunHistory/`,
    `client/src/components/eval/CompareRuns/`, `client/src/components/eval/RunDetail/`,
    `client/src/components/eval/TrendChart/`
  - **Depends-on:** T7, T8
  - **Known gotchas:** no `dangerouslySetInnerHTML`/`Markdown` for prompts or finding text (untrusted);
    `fireEvent` only; `noUncheckedIndexedAccess` → destructure then `!`.
  - **Acceptance:** `RunHistory.test.tsx`: queued/running/failed/completed_with_errors rows show
    status text (AC-33), progress `3/8` for running (AC-16), Compare disabled with one selection and
    enabled with two valid (AC-36); `CompareRuns.test.tsx`: values + signed deltas, model/config/
    dataset versions, added/removed prompt lines, warning on dataset mismatch (AC-34, AC-35);
    `RunDetail.test.tsx`: errored case shows reason, dropped finding shows reason (AC-19, AC-31).

- **T12 — Case editor (shared modal)**
  - **Action:** `components/EvalCaseEditor/`: props `{mode:'draft'|'create'|'edit', initial,
    agentId?, agents, onClose}`; fields name, diff (read-only when `source_finding_id`), PR title/
    body, notes, expectations as raw JSON textarea with valid/invalid indicator (parse +
    `z.array(EvalExpectation)` safeParse) and Save disabled while invalid (AC-11); draft badge for
    drafts, `must_not_flag` label (AC-2); agent select required when no agent (AC-5); maps 422
    `details` paths to field errors (AC-10); 409 with `existing_case_id` → "open existing" link
    (AC-7); Cancel/close calls `onClose` without any request (AC-3); source finding link or
    "unavailable" (AC-9).
  - **Module:** client · **Type:** ui
  - **Skills to use:** react-best-practices, frontend-architecture, react-testing-library, zod,
    security
  - **Owned paths:** `client/src/components/EvalCaseEditor/`
  - **Depends-on:** T1, T4, T7
  - **Known gotchas:** finding title/rationale are untrusted model output → plain text only;
    `"use client"`; helpers (JSON validation, error mapping) in `helpers.ts`, tested.
  - **Acceptance:** `EvalCaseEditor.test.tsx`: draft from accepted finding shows `must_find` + file/
    lines + suggested name and no POST on render (AC-1); dismissed draft shows `must_not_flag` + draft
    badge (AC-2); Cancel fires no fetch (AC-3); Save disabled until an agent is chosen (AC-5); invalid
    JSON toggles indicator and disables Save (AC-11); mocked 422 shows field errors (AC-10); mocked
    409 shows open-existing link (AC-7); manual create posts name/diff/meta/expectations (AC-13).

### Phase 4 — Service, seed, UI surfaces (T15 runs in wave 3; T16, T17 with T10; T13 after T10)

- **T13 — Evals service (application)**
  - **Action:** `modules/evals/service.ts` (`EvalsService(container)`, repo via `new
    EvalsRepository(container.db)`): case CRUD (`validateCase` → `ValidationError(details)`; agent
    must exist in workspace else `NotFoundError`; duplicate source finding → `ConflictError({
    existing_case_id })`); `draftFromFinding(findingId, agentId?)` (untriaged/no_patch →
    `ValidationError` with reason text "the cited file has no diff to replay"; includes
    `existing_case_id`); `startRun(agentId)`: 0 cases → `ValidationError('eval set is empty')`;
    active run → `ConflictError({ active_run_id })`; snapshot cases + `agents.version` + config
    snapshot (provider, model, system_prompt, strategy, enabled linked skills `{id,name,version}`) +
    engine snapshot (wrapped skill bodies) → insert queued → `void runner.execute(id).catch(log)`
    → return run. `reapInterrupted`, `listRuns`, `getRun`, `compare(a,b)` (different agents or
    missing metrics → `ValidationError`), `dashboard()`.
  - **Module:** server · **Type:** backend
  - **Skills to use:** onion-architecture, zod, security
  - **Owned paths:** `server/src/modules/evals/service.ts`,
    `server/src/modules/evals/service.test.ts`
  - **Depends-on:** T3, T6, T9, T10
  - **Known gotchas:** no Drizzle in the service; LLM resolver = `(p) => container.llm(p)`; services
    have no logger — use `app.log` passed in or `console.error` only in the fire-and-forget catch;
    agent disabled is still runnable.
  - **Acceptance:** `service.test.ts` (repo + runner faked via constructor overrides): empty set →
    422 error (AC-17); active run → ConflictError with `active_run_id` (AC-18); start returns
    `queued` before the runner resolves (AC-14); snapshot holds provider/model/prompt/skills with
    versions (AC-14); duplicate → ConflictError with `existing_case_id` (AC-7); compare of two agents
    rejected (AC-36).

- **T14 — Routes + registration + API docs**
  - **Action:** `modules/evals/routes.ts` with the routes in Architecture changes; Zod params/body/
    response from the contracts; `getContext` for workspace; route-level `bodyLimit: 2_097_152` on
    case POST/PUT; `reply.code(202)` on start; at plugin registration `try { await
    service.reapInterrupted() } catch { log warn }` (AC-22). Register `evals` in `modules/index.ts`.
    Add an "Evals" table to `server/docs/api-contracts.md`.
  - **Module:** server · **Type:** backend
  - **Skills to use:** fastify-best-practices, onion-architecture, zod, security
  - **Owned paths:** `server/src/modules/evals/routes.ts`, `server/src/modules/index.ts`,
    `server/docs/api-contracts.md`, `server/test/evals-routes.test.ts`
  - **Depends-on:** T13
  - **Known gotchas:** thin handlers (validate → one service call → reply); `fastify-type-provider-
    zod` 4.x; boot reap must be non-fatal because no-DB tests call `buildApp`.
  - **Acceptance:** `server/test/evals-routes.test.ts` (no DB, `app.inject`): POST eval-case with
    an extra `dataset_version` key → 422; bad uuid param → 422; `buildApp` succeeds without a DB.

- **T15 — Seeded regression set**
  - **Action:** `db/seed-eval.ts` `seedEvalCases(db, workspaceId)`: ≥ 8 Security Reviewer cases
    (hardcoded secret, SQL injection, SSRF, command injection, path traversal = `must_find`; env-var
    lookup, parameterized query, allow-listed fetch = `must_not_flag`; at least one case mixing
    kinds), idempotent by `(agent_id, name)`, dataset version set to the inserted count only on
    first insert. Call it at the end of `seed()` in `db/seed.ts`.
  - **Module:** server · **Type:** backend
  - **Skills to use:** drizzle-orm-patterns, security
  - **Owned paths:** `server/src/db/seed-eval.ts`, `server/src/db/seed-eval.test.ts`,
    `server/src/db/seed.ts`
  - **Depends-on:** T2, T6
  - **Known gotchas:** fixtures are plain data constants exported for the test; diffs must be valid
    unified diffs whose expectation lines fall inside hunks (otherwise grounding drops them).
  - **Acceptance:** `seed-eval.test.ts` (hermetic): every fixture passes `validateCase`; ≥ 8 cases,
    ≥ 2 with `must_not_flag`, ≥ 4 with `must_find` (AC-39 shape). Idempotency proven in T18.

- **T16 — FindingCard "Turn into eval case"**
  - **Action:** Add the action button to `FindingCard`: disabled + `title`/visible hint
    `eval.finding.mustTriageFirst` when neither timestamp is set (AC-4); on click fetch the draft
    (`useEvalDraft`), show 422 reason inline (AC-6), else open `EvalCaseEditor` in draft mode with
    `existing_case_id` surfaced (AC-7).
  - **Module:** client · **Type:** ui
  - **Skills to use:** react-best-practices, react-testing-library
  - **Owned paths:** `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/`
  - **Depends-on:** T12
  - **Known gotchas:** quote bracketed paths in shell/git; keep the existing `prReview` namespace
    for existing strings and add a second `useTranslations("eval")`.
  - **Acceptance:** extend `FindingCard.test.tsx`: untriaged → button disabled with explanation
    (AC-4); accepted → click opens editor with draft (AC-1); mocked 422 → "the cited file has no diff
    to replay" visible (AC-6). Existing FindingCard/FindingsPanel tests still pass.

- **T17 — Agent editor Evals tab**
  - **Action:** Add `{ key: "evals", labelKey: "editor.tabs.evals", icon: <registered icon> }` to
    `TABS`; render `EvalsTab` in `AgentEditor.tsx`. `EvalsTab/`: latest completed run
    `MetricCards` with deltas vs previous completed (AC-32); case list (name, `must_find`/
    `must_not_flag` counts, outcome text incl. never run — AC-8); open case → editor (AC-9); New
    case (AC-13); "Run all evals" disabled with reason when 0 cases (AC-17), shows active-run
    progress and conflict message (AC-16/18); `RunHistory` + Compare + `RunDetail` (AC-33/34).
  - **Module:** client · **Type:** ui
  - **Skills to use:** react-best-practices, frontend-architecture, react-testing-library
  - **Owned paths:** `client/src/app/agents/[id]/_components/AgentEditor/constants.ts`,
    `client/src/app/agents/[id]/_components/AgentEditor/AgentEditor.tsx`,
    `client/src/app/agents/[id]/_components/AgentEditor/_components/EvalsTab/`
  - **Depends-on:** T11, T12
  - **Known gotchas:** tab label lives in `agents` namespace (exists); verify icon in
    `client/src/vendor/ui/icons.tsx`; keep `AgentEditor.test.tsx` green.
  - **Acceptance:** `EvalsTab.test.tsx`: each outcome state rendered as text (AC-8); deltas with
    sign/arrow text (AC-32); Run disabled with 0 cases (AC-17); newest-first history incl. failed
    (AC-33).

### Phase 5 — Dashboard, integration, verification (after their deps)

- **T18 — Integration tests (real Postgres)**
  - **Action:** `server/test/evals.it.test.ts` with `startPg` + `buildApp({db, overrides: { llm:
    { openai: new MockLLMProvider('openai', { structured: <review fixture on a seeded line> }) } }})`,
    gated by `dockerAvailable()`.
  - **Module:** server · **Type:** backend
  - **Skills to use:** fastify-best-practices, drizzle-orm-patterns
  - **Owned paths:** `server/test/evals.it.test.ts`
  - **Depends-on:** T14, T15
  - **Known gotchas:** poll the run until terminal (helper loop with deadline, no fixed sleeps);
    the boot reaper runs at `buildApp`, so seed the `running` row **before** building the second
    app.
  - **Acceptance:** `pnpm exec vitest run test/evals.it.test.ts` passes with Docker and reports
    skipped without it. Covers: migrations applied + eval routes 200 (AC-42); `GET eval-draft` then
    no save → case count unchanged (AC-3); create/edit/delete → dataset version 1,2,3 (AC-12);
    duplicate source finding → 409 with `existing_case_id` (AC-7); empty set → 4xx (AC-17); second
    start while active → 409 with `active_run_id` (AC-18); run record has snapshot + versions + provider
    + model (AC-14); seeded `running` row → after boot `failed`/"interrupted" (AC-22); `reviews`,
    `findings`, `agent_runs`, `run_traces`, `memory` counts unchanged after a completed run while
    `eval_runs`/`eval_run_results` gained rows (AC-23); `agents.version` unchanged by case CRUD;
    runs listed newest first (AC-33); `seed()` twice → same case count, kind counts per AC-39;
    foreign-workspace case id → 404.

- **T19 — `pnpm verify:l06`**
  - **Action:** Add script `"verify:l06": "tsc --noEmit -p tsconfig.json && vitest run
    src/vendor/shared/contracts/eval-pipeline.test.ts src/modules/evals test/l06
    test/evals.it.test.ts"` to `server/package.json`. Write `test/l06/spec-presence.test.ts`
    (`../specs/eval-pipeline.md` exists and contains `SPEC-2026-12-10-eval-pipeline`) and
    `test/l06/eval-contract-parity.test.ts` (server and client `contracts/eval-pipeline.ts` byte-equal
    and both barrels export it).
  - **Module:** server · **Type:** backend
  - **Skills to use:** typescript-expert
  - **Owned paths:** `server/package.json`, `server/test/l06/`
  - **Depends-on:** T3, T5, T9, T13, T18
  - **Known gotchas:** paths resolve from `server/` (use `fileURLToPath(new URL(...))`); no network,
    no Docker required (the it test self-skips); must finish < 60 s without Docker.
  - **Acceptance:** `cd server && pnpm verify:l06` exits 0 (AC-41) covering AC-24, 25, 26, 15, 40 and
    spec presence; temporarily editing one character in the client contract copy makes it exit
    non-zero (manual check, reverted).

- **T20 — Eval Dashboard pages + sidebar**
  - **Action:** Add nav item `{ key: "eval", label: "Eval Dashboard", icon: <registered>, href:
    "/eval", gKey: "e" }` to `SKILLS LAB` in `nav.ts`. `app/eval/page.tsx` (RSC shell) +
    `_components/EvalDashboardView` (agents with ≥1 case: name, model, latest recall/precision/
    grounding, cases passed, `Sparkline` trend; recent runs across agents with status — AC-37).
    `app/eval/[agentId]/page.tsx` (`await params`) + `_components/AgentEvalView` (MetricCards with
    deltas, TrendChart, RunHistory + Compare + RunDetail — AC-38). `data-testid="eval-dashboard"`.
  - **Module:** client · **Type:** ui
  - **Skills to use:** next-best-practices, frontend-architecture, react-best-practices,
    react-testing-library
  - **Owned paths:** `client/src/vendor/ui/nav.ts`, `client/src/app/eval/`
  - **Depends-on:** T11
  - **Known gotchas:** confirm how AppShell resolves nav labels (`shell.json` key `eval` exists);
    `gKey` must not collide with existing (`p,c,s,a,v,,`); Next 15 `params` is a Promise.
  - **Acceptance:** `EvalDashboardView.test.tsx` (agents rows + recent runs with status text, empty
    state) and `AgentEvalView.test.tsx` (metric cards with deltas, history with Compare).

- **T21 — E2E navigation flow**
  - **Action:** `e2e/specs/08-eval-dashboard.flow.json`: open `{BASE}/eval`, wait networkidle, wait
    text "Eval Dashboard" and "Security Reviewer" (seeded cases), click the agent, wait for its
    history heading. No run is started (no LLM).
  - **Module:** e2e · **Type:** e2e
  - **Skills to use:** none beyond `e2e/docs/flows.md`
  - **Owned paths:** `e2e/specs/08-eval-dashboard.flow.json`, `e2e/specs/coverage.md`
  - **Depends-on:** T15, T20
  - **Known gotchas:** flows auto-load from `specs/`; assert only seeded, deterministic text.
  - **Acceptance:** `./scripts/e2e.sh` passes including the new flow (AC-37 e2e).

- **T22 — Sensitivity CLI (manual AC-43)**
  - **Action:** `server/src/modules/evals/sensitivity-cli.ts` (tsx entry): for the Security
    Reviewer, record the current prompt, run baseline → prompt without the secrets focus → "flag
    every changed line" prompt via `EvalsService` + `AgentsRepository.update`, wait for each run,
    restore the prompt, print the markdown rows for the spec table (config v, dataset v, model,
    metrics, cost). Document usage in the file header (`cd server && pnpm exec tsx
    src/modules/evals/sensitivity-cli.ts`).
  - **Module:** server · **Type:** backend
  - **Skills to use:** onion-architecture, security
  - **Owned paths:** `server/src/modules/evals/sensitivity-cli.ts`
  - **Depends-on:** T14
  - **Known gotchas:** real model + credentials via `SecretsProvider` only; never part of
    `verify:l06`; restore the prompt in `finally`.
  - **Acceptance:** typecheck clean; the user runs it and pastes three rows into the spec table
    (manual — AC-43; the model-free counterpart is `sensitivity.test.ts` in T9).

## Dependency DAG

```mermaid
flowchart LR
  T1[T1 contracts] --> T5[T5 scoring]
  T1 --> T6[T6 validation+draft]
  T1 --> T7[T7 client hooks]
  T1 --> T8[T8 ui helpers+metrics]
  T4[T4 i18n] --> T8
  T2[T2 schema+migration] --> T10[T10 repository]
  T5 --> T9[T9 runner]
  T6 --> T9
  T9 --> T10
  T3[T3 ConflictError+tsc fix] --> T13[T13 service]
  T6 --> T13
  T9 --> T13
  T10 --> T13
  T13 --> T14[T14 routes]
  T2 --> T15[T15 seed]
  T6 --> T15
  T14 --> T18[T18 it tests]
  T15 --> T18
  T18 --> T19[T19 verify:l06]
  T7 --> T11[T11 history/compare/detail]
  T8 --> T11
  T7 --> T12[T12 case editor]
  T4 --> T12
  T12 --> T16[T16 FindingCard]
  T11 --> T17[T17 Evals tab]
  T12 --> T17
  T11 --> T20[T20 dashboard]
  T20 --> T21[T21 e2e]
  T15 --> T21
  T14 --> T22[T22 sensitivity CLI]
```

**Critical path:** T1 → T5 → T9 → T10 → T13 → T14 → T18 → T19 (8 steps). Client track
(T1/T4 → T7/T8 → T11/T12 → T16/T17/T20 → T21) runs alongside. Concurrency waves:
{T1,T2,T3,T4} → {T5,T6,T7,T8} → {T9,T11,T12,T15} → {T10,T16,T17,T20} → {T13} → {T14} →
{T18,T21,T22} → {T19}. Within each wave owned paths are disjoint (T9 is the only task touching
`reviews/run-executor.ts`; T3 the only one touching `reviews/repository/`).

## AC → task traceability

| AC | Tasks | AC | Tasks | AC | Tasks |
|---|---|---|---|---|---|
| 1 | T6, T12, T16 | 16 | T7, T9, T11, T17 | 31 | T8, T11 |
| 2 | T6, T12 | 17 | T13, T17, T18 | 32 | T8, T17 |
| 3 | T12, T18 | 18 | T2, T10, T13, T18 | 33 | T10, T11, T17, T18 |
| 4 | T16 | 19 | T9, T11 | 34 | T8, T11 |
| 5 | T6, T12 | 20 | T9 | 35 | T8, T11 |
| 6 | T6, T13, T16 | 21 | T9 | 36 | T8, T11, T13 |
| 7 | T2, T13, T12, T18 | 22 | T10, T14, T18 | 37 | T20, T21 |
| 8 | T10, T17 | 23 | T9, T18 | 38 | T20 |
| 9 | T12, T17 | 24 | T5, T9, T19 | 39 | T15, T18 |
| 10 | T6, T12, T14 | 25 | T5, T19 | 40 | T1, T19 |
| 11 | T12 | 26 | T5, T19 | 41 | T3, T19 |
| 12 | T2, T10, T18 | 27 | T5 | 42 | T18, T19 |
| 13 | T12, T17, T18 | 28 | T5 | 43 | T9 (model-free), T22 (manual) |
| 14 | T13, T18 | 29 | T5, T8 | NF size/scope | T6, T14, T18 |
| 15 | T9, T19 | 30 | T5 | NF perf | T5, T10 |

## Testing strategy

- Server unit (hermetic): `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts'` — scoring,
  validation, draft, runner (stub LLM), sensitivity, service, routes (no DB), seed fixtures,
  contract, parity, spec presence.
- Server integration: `cd server && pnpm exec vitest run .it.test` — `test/evals.it.test.ts`
  (skips without Docker).
- Verification: `cd server && pnpm verify:l06` (model-free, < 60 s without Docker).
- Client: `cd client && pnpm test` + `pnpm typecheck` (baseline 7 errors).
- E2E: `./scripts/e2e.sh` (seeded stack, no LLM).
- reviewer-core: `cd reviewer-core && npm test` must stay green (no change).

## Risks & mitigations

- drizzle-kit interactive prompt hangs T2 → drops and adds in two separate generate steps, stdin
  from `/dev/null`, SQL grepped per step; abort and
  simplify if a question appears.
- Contract drift between copies → T1 single owner, zod-only imports, byte-equality test (T19).
- Large snapshots slow history → list queries exclude `cases_snapshot`/`engine_snapshot`; index
  `(agent_id, started_at desc)`; limit ≤ 200.
- Race on concurrent start → partial unique index + 23505 mapping to 409.
- `eval.json` key gaps discovered late → T4 enumerates subtrees up front; gaps reported, added in a
  follow-up edit after the wave (never concurrently).
- Orphaned runs after crash → plugin-time reaper (AC-22), non-fatal.
- Prompt-injection via case text → only reviewer-core wrapping is used; title moved into wrapped
  `prDescription`; skill wrapping shared with run-executor (T9).

## Red-flags check

- [x] Every requirement maps to a task (traceability table; AC-43 partially manual by nature)
- [x] No specification was authored or edited — requirements were taken as input
- [x] Execution mode is recorded and the plan is shaped for it
- [x] Dependencies form a DAG (no cycles)
- [x] (multi-agent) Concurrent tasks have non-overlapping Owned paths
- [x] Every Acceptance is measurable (named tests / command exit codes)
- [x] Schema callout: the empty, reader-less `eval_runs` stub is reshaped (per-case columns
      dropped) per user decision; `agents` gains one counter column
- [x] No edits to existing shared contracts — new `eval-pipeline.ts` only; `ConflictError` is
      additive to `platform/errors.ts`
