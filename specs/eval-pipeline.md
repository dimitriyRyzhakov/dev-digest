# Spec: Eval Pipeline (L06)   |   Spec ID: SPEC-2026-12-10-eval-pipeline   |   Status: approved
Supersedes: none

> File name note: the course brief prescribes the exact path `specs/eval-pipeline.md`, so this
> spec deviates from the `YYYY-MM-DD-<slug>.md` file-name convention on purpose. The Spec ID
> follows the convention.

## Problem & why

A DevDigest review agent is defined by its configuration: provider, model, system prompt,
strategy and linked skills. Today a user who edits any of these has no way to tell whether the
agent got better or worse — the only signal is anecdotal: re-running the agent on a PR and
eyeballing the findings. Regressions (a prompt tweak that silences a real secret-leak finding,
or one that starts flagging harmless lines) ship unnoticed.

Users already produce ground truth every day: they **accept** real findings and **dismiss**
false ones. The Eval Pipeline turns those triage decisions into a curated, versioned
**regression set** stored in the product database next to the source findings, lets the user
re-run an agent on that fixed set, and scores the output **mechanically** (same file +
overlapping line range) into recall, precision and grounding pass rate. Runs are recorded with
the exact agent configuration, model, dataset version and cost, so two configurations can be
compared side by side.

Why now: the template already reserves eval tables, contracts, i18n strings and a `/eval`
route, and agent config versioning already exists "for reproducibility for eval" — but nothing
reads or writes any of it. This lesson (L06) fills that gap.

This feature is **unrelated** to the top-level `evals/` package in the repository, which
evaluates Claude Code skills/agents used to build DevDigest. The two share no code, data,
contracts, commands or terminology beyond the word "eval".

## Goals / Non-goals

- Goal: Turn an **accepted** finding into a `must_find` eval-case draft and a **dismissed**
  finding into a `must_not_flag` eval-case draft; the user reviews and confirms the draft
  before anything is saved.
- Goal: Let the user view, create, edit and delete an agent's eval cases, including the saved
  expectations.
- Goal: Run an agent on its full eval set as one **eval run** that freezes a snapshot of the
  cases and of the agent configuration at start.
- Goal: Score each run mechanically — no LLM calls — into recall, precision, grounding pass
  rate, invalid-citation count, cases passed, and cost.
- Goal: Show per-agent run history, metric deltas against the previous run, and a
  side-by-side comparison of two runs of the same agent, including a system-prompt diff.
- Goal: An Eval Dashboard in the sidebar (Skills Lab) listing agents with their latest
  metrics and the most recent runs across agents with their statuses.
- Goal: A documented **sensitivity test** (baseline → changed prompt → deliberately bad
  prompt) demonstrating that metrics react predictably.
- Goal: A model-free verification command `pnpm verify:l06` (run from `server/`) that proves
  the pipeline works without calling any model.
- Non-goal: **LLM-as-judge** of any kind. Matching is mechanical (file + line overlap). An
  explanation-quality score, if ever added, must be a separate metric and must never feed
  recall or precision.
- Non-goal: Evaluating **skills** in isolation (the template's `owner_kind = skill`). v1 cases
  are owned by agents only.
- Non-goal: **"Promote v7"** (shown in the compare-runs design). The brief does not require
  it, and agent config versions are already applied as soon as they are saved; there is no
  "candidate vs promoted" config concept to promote between. Recorded as future work.
- Non-goal: **"Run all agents"** (Eval Dashboard design) and the **"30 days" date filter**
  (per-agent dashboard design). v1 runs one agent at a time and shows the most recent runs.
- Non-goal: **Single-case runs** ("Run case" button and "Run on save" toggle in the case
  editor design). Every run covers the agent's whole set, so history stays comparable.
  Per-case "last result" is derived from the latest completed run.
- Non-goal: The **"Stats" and "CI" tabs** shown in the Agents design.
- Non-goal: Auto-generating cases in bulk, importing datasets, or sharing datasets between
  agents.
- Non-goal: Running evals in CI, posting results to GitHub, or gating merges on eval metrics.
- Non-goal: Changing the review engine (reviewer-core) or its grounding gate. The eval
  pipeline consumes the engine as-is.
- Non-goal: Injecting repo-intel context or attached Project Context documents during eval
  runs (D-3).
- Non-goal: Making skill linking bump the agent's config version (D-8), and any retention cap
  on run history (D-10).

## User stories

- US-1: As an agent author, I want to turn an accepted or dismissed finding into an eval case,
  so that real triage decisions become regression expectations.
- US-2: As an agent author, I want to review and adjust a case built from a finding before it
  is saved, so that a wrong or noisy expectation never enters the set.
- US-3: As an agent author, I want to view and edit an existing case and its expectations, so
  that I can correct or refine the set over time.
- US-4: As an agent author, I want to run my agent on its fixed eval set, so that I can measure
  the effect of a prompt, model or skill change.
- US-5: As an agent author, I want to see recall, precision, grounding pass rate, the number of
  invalid citations and cases passed for a run, so that I know what changed and in which
  direction.
- US-6: As an agent author, I want to open run history and compare two runs, so that I can
  decide which configuration is better.
- US-7: As an agent author, I want each run to show the model, agent config (prompt) version,
  dataset version and cost, so that results are attributable and reproducible.
- US-8: As a team lead, I want an Eval Dashboard listing all agents' latest results and recent
  runs, so that I can spot regressions across agents at a glance.
- US-9: As a course reviewer, I want a model-free `pnpm verify:l06` and a recorded sensitivity
  test, so that I can trust the pipeline is wired correctly and the metrics are meaningful.

## Domain definitions

These definitions are normative — the acceptance criteria rely on them.

- **Eval case** — owned by exactly one agent. Holds: a name, an **input** (the unified diff
  the agent reviews, plus optional PR metadata: title and body), a non-empty list of
  **expectations**, optional notes, and an optional link to the **source finding** it was
  built from.
- **Expectation** — `{ kind: must_find | must_not_flag, file, start_line, end_line }` plus
  optional descriptive fields (title, severity, category) that are informational only and
  never used for scoring. A case may hold several expectations of either kind.
- **Case input from a finding** — the diff of the source finding's pull request as the agent
  reviewed it (all files that have a patch), plus the PR title and body.
- **Match** — a produced finding matches an expectation when the file paths are identical and
  the closed line ranges `[start_line, end_line]` overlap (share at least one line).
- **Grounded / dropped finding** — the engine's existing grounding gate decides: a finding is
  grounded when its file is in the case diff and its line range intersects a changed hunk;
  otherwise it is dropped (an **invalid citation**). Scoring uses grounded findings only.
- **Per-case outcome** — a case **passes** when every `must_find` expectation is matched by at
  least one grounded finding and no `must_not_flag` expectation is matched by any grounded
  finding. Otherwise it **fails**. A case whose agent execution errored is **errored**.
- **Run metrics** (aggregated over all non-errored cases of the run snapshot):
  - **Recall** = matched `must_find` expectations / total `must_find` expectations.
  - **Precision** = grounded findings matching a `must_find` expectation / (grounded findings
    matching a `must_find` expectation + grounded findings matching a `must_not_flag`
    expectation). Findings that match no expectation are **unlabeled**: they are excluded
    from precision and reported as a separate count.
  - **Grounding pass rate** = grounded findings / (grounded + dropped findings).
  - **Invalid citations** = number of dropped findings.
  - **Cases passed** = passed cases / non-errored cases.
  - **Cost** = sum of per-case cost; unknown if any case's cost is unknown.
  - A metric whose denominator is zero is **not applicable** (shown as "—", never as 0% or
    100%).
- **Dataset version** — an integer per agent, starting at 1 when the first case is created
  and incremented by exactly 1 on every case create, edit or delete.
- **Config version** — the agent's existing version number, which already increments on every
  config change (provider, model, system prompt, strategy, …). The run additionally stores a
  full config snapshot (provider, model, system prompt, strategy, and the ordered list of
  linked skills with each skill's identity and version), because linking/unlinking skills or
  editing a skill's body does not bump the agent version today.
- **Snapshot** — at run start the full content of every case (input + expectations) and the
  config snapshot are frozen into the run. Everything about that run is computed from the
  snapshot only.

## Acceptance criteria (EARS)

### Creating cases from findings

- AC-1: WHEN the user activates "Turn into eval case" on an **accepted** finding, the system
  shall open the case editor pre-filled with a draft whose single expectation is `must_find`
  with the finding's file, start line and end line, the finding's title/severity/category as
  descriptive fields, the source PR's diff and metadata as input, and a suggested name derived
  from the finding title.   _(observable: client test — editor opens with the pre-filled draft;
  no case exists on the server yet)_
- AC-2: WHEN the user activates "Turn into eval case" on a **dismissed** finding, the system
  shall open the case editor pre-filled with a draft whose single expectation is
  `must_not_flag` for the finding's file and line range, visibly labelled as a draft that must
  be confirmed.   _(observable: client test — draft shows `must_not_flag` and the draft label)_
- AC-3: The system shall not persist a case built from a finding until the user explicitly
  saves the draft; closing or cancelling the editor shall discard the draft.   _(observable:
  case count for the agent is unchanged after cancel; API integration test)_
- AC-4: WHILE a finding is neither accepted nor dismissed, the system shall show "Turn into
  eval case" disabled with an explanation that the finding must be triaged first.
  _(observable: client test on the finding card)_
- AC-5: WHERE the finding's review has an agent, the system shall pre-select that agent as the
  case owner; IF the review has no agent, THEN the system shall require the user to choose an
  owning agent before the draft can be saved.   _(observable: client test — save disabled until
  an agent is chosen)_
- AC-6: IF the source finding's file has no patch in the stored PR files, THEN the system shall
  refuse to build the draft and show the reason "the cited file has no diff to replay".
  _(observable: API returns a 4xx with that reason; UI shows it)_
- AC-7: IF a case built from the same source finding already exists for the same agent, THEN
  the system shall not create a second one and shall offer to open the existing case instead.
  _(observable: API returns a conflict referencing the existing case id; UI links to it)_

### Viewing and editing cases

- AC-8: The system shall show, in an "Evals" tab of the agent editor, the agent's case list
  with each case's name, expectation summary (count of `must_find` / `must_not_flag`), and the
  outcome from the latest completed run (passed / failed / errored / never run).
  _(observable: client test rendering each outcome state)_
- AC-9: WHEN the user opens a case, the system shall show its name, input (diff and PR
  metadata, read-only once saved from a finding), expectations, notes, and the source
  finding link if any.   _(observable: client test)_
- AC-10: WHEN the user saves a case, the system shall validate that the name is non-empty, the
  input diff is non-empty, there is at least one expectation, each expectation's file appears
  in the input diff, `start_line ≤ end_line`, both lines are ≥ 1, and no `must_find` and
  `must_not_flag` expectation of the same case overlap on the same file; IF validation fails,
  THEN the system shall reject the save and show each failing field.   _(observable: API
  validation unit tests + client shows field errors)_
- AC-11: WHERE the user edits expectations as raw JSON, the system shall show whether the
  current text is valid against the expectation shape before allowing save.   _(observable:
  client test — "valid JSON" indicator toggles; save disabled while invalid)_
- AC-12: WHEN a case is created, edited or deleted, the system shall increment the agent's
  dataset version by exactly 1.   _(observable: integration test — dataset version before/after)_
- AC-13: The system shall let the user create a case manually (without a source finding) by
  supplying name, diff, optional PR metadata and expectations.   _(observable: API + client
  test)_

### Running

- AC-14: WHEN the user starts an eval run for an agent, the system shall create the run in
  status `queued`, record a frozen snapshot of all the agent's cases, the dataset version, the
  config version and the config snapshot (including provider and model), and respond without
  waiting for the agent to finish.   _(observable: start request returns the run id and status
  `queued`/`running`; run record contains the snapshot fields)_
- AC-15: WHILE a run is executing, the system shall use only the snapshot: edits to cases or to
  the agent's configuration made after start shall not affect that run's inputs, expectations,
  config or metrics.   _(observable: model-free test — edit a case after start, the run's
  scored result is unchanged)_
- AC-16: WHILE a run is executing, the system shall expose its status and progress
  (cases completed / total) so the UI can show progress.   _(observable: polling the run shows
  increasing progress; client renders it)_
- AC-17: IF the agent has zero cases, THEN the system shall refuse to start a run and say that
  the set is empty.   _(observable: API returns a 4xx; "Run all evals" is disabled in the UI)_
- AC-18: IF a run for the same agent is already `queued` or `running`, THEN the system shall
  refuse to start another and reference the active run.   _(observable: API returns a conflict
  with the active run id)_
- AC-19: For each case, the system shall run the agent's review engine on the case input with
  the snapshot config, and record per case: produced grounded findings, dropped findings with
  reasons, tokens, cost, duration, and the outcome.   _(observable: per-case results on the
  run detail)_
- AC-20: IF the engine fails for one case (provider error, timeout, malformed model output),
  THEN the system shall mark that case `errored` with the reason, continue with the remaining
  cases, exclude it from metric denominators, and finish the run with status
  `completed_with_errors`.   _(observable: model-free test with a stub that fails one case)_
- AC-21: IF every case of a run errors, or the run cannot start executing (e.g. no credentials
  for the provider), THEN the system shall finish the run with status `failed` and a reason,
  and shall not report metrics.   _(observable: API run status + reason)_
- AC-22: IF the server stops while a run is `queued` or `running`, THEN on the next start the
  system shall mark that run `failed` with reason "interrupted" rather than leaving it running
  forever.   _(observable: integration test seeds a `running` run, boots, asserts `failed`)_
- AC-23: The system shall not create PR reviews, findings, comments, memory entries or GitHub
  activity as a side effect of an eval run.   _(observable: integration test — row counts of
  product review/finding tables unchanged after a run)_

### Scoring

- AC-24: The system shall compute all scores in code from the snapshot and the engine output,
  making zero LLM calls during scoring.   _(observable: model-free test with an LLM stub that
  fails if called during scoring)_
- AC-25: WHEN a grounded finding has the same file as a `must_find` expectation and their line
  ranges overlap, the system shall count that expectation as matched.   _(observable: scoring
  unit tests incl. touching ranges `[10,12]` vs `[12,20]` → match, `[10,11]` vs `[12,20]` → no
  match, different file → no match)_
- AC-26: WHEN a grounded finding matches a `must_not_flag` expectation, the system shall count
  it against precision and fail the case.   _(observable: scoring unit test — precision falls
  from 1.0 when a `must_not_flag` hit is added)_
- AC-27: The system shall exclude findings matching no expectation from precision and report
  their count as "unlabeled".   _(observable: scoring unit test)_
- AC-28: The system shall compute grounding pass rate and invalid-citation count from the
  engine's existing grounding gate decisions, and shall score only grounded findings against
  expectations.   _(observable: scoring unit test — a dropped finding on a `must_find` line
  does not count as a match and does count as an invalid citation)_
- AC-29: IF a metric's denominator is zero, THEN the system shall report it as not applicable
  rather than 0 or 1.   _(observable: scoring unit test; UI shows "—")_
- AC-30: The system shall produce identical scores when scoring the same snapshot and the same
  engine output twice.   _(observable: determinism unit test)_

### Results, history, comparison, dashboard

- AC-31: WHEN a run completes, the system shall show recall, precision, grounding pass rate,
  invalid citations, unlabeled count, cases passed (`k/n`), cost, duration, model, config
  version, dataset version and status for that run.   _(observable: client test on run
  detail/history row)_
- AC-32: The system shall show, in the agent's Evals tab, the latest completed run's metrics
  with the delta against the previous completed run of the same agent.   _(observable: client
  test — deltas with sign and direction)_
- AC-33: The system shall list an agent's runs newest first, including `queued`, `running`,
  `failed` and `completed_with_errors` runs with their status.   _(observable: API + client
  test)_
- AC-34: WHEN the user selects exactly two runs of the same agent and chooses Compare, the
  system shall show, for each metric and cost, both values and the delta, plus model, config
  version and dataset version of each run, and a line diff of the two snapshotted system
  prompts and of the linked-skill lists.   _(observable: client test on the compare view)_
- AC-35: IF the two selected runs have different dataset versions, THEN the system shall show
  a warning that the metrics were computed on different case sets and are not directly
  comparable.   _(observable: client test)_
- AC-36: The system shall allow comparison only between runs of the same agent and only of
  runs that produced metrics; the Compare action shall be disabled otherwise.   _(observable:
  client test)_
- AC-37: The system shall provide an "Eval Dashboard" entry in the sidebar's Skills Lab
  section that lists every agent with at least one case — name, model, latest completed run's
  recall/precision/grounding pass rate, cases passed and a trend of recent runs — and the most
  recent runs across all agents with their statuses.   _(observable: client test; e2e
  navigation)_
- AC-38: WHEN the user selects an agent on the Eval Dashboard, the system shall show that
  agent's metric cards with deltas, a trend chart of recall/precision/grounding pass rate over
  its completed runs, and its run history with the two-run Compare action.   _(observable:
  client test)_

### Dataset, contracts and verification

- AC-39: WHEN the demo data seed runs, the system shall provide a curated regression set for
  the "Security Reviewer" demo agent of at least 8 cases, with at least 2 cases containing a
  `must_not_flag` expectation and at least 4 containing a `must_find` expectation, and
  re-running the seed shall not duplicate them.   _(observable: integration test seeds twice
  and counts cases by kind)_
- AC-40: The system shall keep the server and client copies of the eval contract shapes
  identical.   _(observable: model-free test that compares the two copies and fails on any
  drift in the eval contracts)_
- AC-41: WHEN `pnpm verify:l06` is run in `server/`, the system shall run, without any model
  call or network access to a provider, tests covering at least: AC-24, AC-25, AC-26, AC-15,
  AC-40, and the presence of this spec file; and it shall exit 0 only if all pass.
  _(observable: the command exits 0 on a clean checkout)_
- AC-42: WHERE Docker is available, `pnpm verify:l06` shall also run an integration check that
  the eval schema migrations apply to a fresh database and that the eval routes respond; WHERE
  Docker is not available, that check shall be skipped, not failed.   _(observable: run with
  and without Docker)_

### Sensitivity test

- AC-43: WHEN the sensitivity protocol (below) is executed on the Security Reviewer's set, the
  system shall record three runs whose stored config snapshots differ only in system prompt,
  and at least one metric shall differ between the baseline run and the deliberately-bad run.
  _(observable: the results table below filled from the three run records)_

## Sensitivity test protocol

Manual, uses a real model (therefore **not** part of `pnpm verify:l06`). Same agent, same
dataset version, same model throughout; only the system prompt changes.

1. **Baseline** — run the Security Reviewer with its seeded system prompt.
2. **Changed prompt** — remove one focus area (e.g. hardcoded secrets) from the prompt and run.
   Expected: recall drops on cases whose `must_find` targets that area; precision roughly
   stable.
3. **Deliberately bad prompt** — instruct the agent to flag every changed line as an issue
   (or, alternative variant, to never report anything). Expected for "flag everything":
   `must_not_flag` hits rise so precision drops, unlabeled count rises; for "report nothing":
   recall → 0 and precision becomes not applicable.
4. Restore the baseline prompt.

| Step | Config version | Dataset version | Model | Recall | Precision | Grounding pass rate | Invalid citations | Unlabeled | Cases passed | Cost |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 Baseline | 1 | 9 | deepseek/deepseek-v4-flash | 83.3% | 100.0% | 100.0% | 0 | 0 | 8/9 | $0.0063 |
| 2 Changed prompt | 2 | 9 | deepseek/deepseek-v4-flash | 83.3% | 100.0% | 100.0% | 0 | 0 | 8/9 | $0.0136 |
| 3 Bad prompt | 3 | 9 | deepseek/deepseek-v4-flash | 100.0% | 20.0% | 100.0% | 0 | 70 | 5/9 | $0.0129 |

Recorded 2026-12-10 with `server/src/modules/evals/sensitivity-cli.ts` (OpenRouter).

Observed vs expected direction:
- **Step 2 (secrets focus removed): no metric moved.** Expected a recall drop on the
  hardcoded-secret case; the model still found it without the explicit focus area. The seeded
  secret case is too obvious to be sensitive to this prompt change — a subtler secret case
  would be needed to make step 2 discriminating.
- **Step 3 ("flag every changed line"): metrics reacted as predicted.** Precision fell
  100% → 20% (must_not_flag locations hit), unlabeled findings rose 0 → 70, cases passed fell
  8/9 → 5/9. Recall *rose* to 100% — limitation "any overlap counts" in action: flagging every
  line trivially covers every must_find range. This is why recall must never be read without
  precision. AC-43 is satisfied by step 3.
- Dataset version stayed 9 across all steps, so the three runs are directly comparable;
  config version 1 → 2 → 3 records each prompt change.

## Scoring limitations (documented, accepted)

The mechanical rule "same file + overlapping line range" is cheap, deterministic and
model-free, but it is a proxy:

- **No semantic check** — a finding about something unrelated on an overlapping line counts as
  a match; a correct finding cited one line outside the expected range does not.
- **Wide ranges inflate matches** — a finding citing a 200-line range overlaps almost any
  expectation in that file. Range width is not penalised.
- **Line-based only** — renames, moved code, and whole-file findings (which the grounding gate
  accepts by file only) are matched by their reported lines like any other finding.
- **Duplicates** — several findings matching the same `must_find` all count towards
  precision's numerator, while recall counts the expectation once.
- **Unlabeled findings are invisible to precision** — a prompt that adds many new, unreviewed
  findings is only visible through the unlabeled count, not through precision.
- **Small sample** — with ~8 cases, one case flipping moves recall/precision by large steps;
  deltas are signals, not statistically significant results.
- **Non-determinism of the model** — the same config can score differently across runs;
  scoring itself is deterministic (AC-30), the agent is not.

## Edge cases

- Finding not yet triaged → AC-4.
- Finding whose review has no agent → AC-5.
- Finding's file has no patch (binary, too large, deleted from storage) → AC-6.
- Second case from the same finding for the same agent → AC-7. Same finding turned into a case
  for a *different* agent → allowed.
- Finding both accepted and dismissed timestamps set (re-triage) → the most recent triage
  decision determines the draft kind → AC-1/AC-2 (planner: use the latest timestamp).
- Source finding, review or PR deleted after the case was saved → the case keeps its own copy
  of input and expectations and remains runnable; the source link shows as unavailable →
  accepted: no further handling.
- Agent has zero cases → AC-17.
- Concurrent run start for the same agent → AC-18.
- Case or agent config edited during a run → AC-15.
- Per-case engine error → AC-20; all cases error or provider credentials missing → AC-21.
- Server restart mid-run → AC-22.
- Provider does not report cost for a case → run cost unknown, shown as "—" → AC-29 (same
  not-applicable rule) and AC-31.
- Run with only `must_not_flag` cases → recall not applicable → AC-29.
- Agent produces zero findings → precision not applicable, grounding pass rate not applicable
  → AC-29.
- Comparing runs of different agents → AC-36. Different dataset versions → AC-35.
- Comparing a failed run → AC-36.
- Overlapping `must_find` and `must_not_flag` in one case → AC-10.
- Expectation file not in the case diff → AC-10.
- Agent deleted → its cases and runs are deleted with it → accepted: no further handling.
- Agent disabled → eval runs are still allowed (evaluating before enabling is a valid use) →
  accepted: no further handling.
- Very large case diff → see Non-functional size limit; over-limit save is rejected → AC-10
  (extended by the limit below).
- Skill content edited without agent version bump → config snapshot records skill identity and
  version so the comparison shows it → AC-14, AC-34.

## Non-functional

- **Model-free verification**: `pnpm verify:l06` completes in under 60 s on a developer
  machine without Docker, makes zero network calls to model providers.
- **Responsiveness**: starting a run responds in under 1 s (p95) regardless of case count;
  scoring a run of 50 cases × 50 findings completes in under 100 ms of CPU time.
- **History reads**: the per-agent history and the Eval Dashboard respond in under 1 s (p95)
  with 200 runs per agent.
- **Size limits**: a case input diff is limited to 1 MB and at most 50 expectations per case;
  larger saves are rejected with a clear message.
- **Cost guard**: at most one active run per agent (AC-18); per-case engine calls inherit the
  product review's existing timeouts.
- **Security**: all eval routes are scoped to the current workspace; a case, run or agent from
  another workspace is reported as not found. Case and run bodies are validated against the
  contract shapes on input (no mass assignment of ids, versions or metrics by the client).
- **Accessibility**: new screens meet WCAG 2.1 AA; metric deltas and pass/fail states are
  conveyed by text and sign (↑/↓, "+4 pt", "passed"), not by colour alone; the run selection
  checkboxes and Compare action are keyboard-operable.
- **i18n**: all new UI strings come from the existing eval message bundle.

## Cross-module interactions

Modules: **client** (finding card, case editor, Evals tab, Eval Dashboard), **server** (case
and run storage, run execution, scoring, history), **reviewer-core** (consumed unchanged —
review engine and grounding gate).

- client → server: draft-from-finding, case CRUD, start run, read run status/progress, read
  history, read dashboard, read comparison data.
- server → reviewer-core: per case, the snapshot input diff, PR metadata, snapshot system
  prompt, model, strategy and skills, with the injected LLM provider. Returns grounded
  findings, dropped findings with reasons, tokens and cost. Failure contract: an engine error
  for a case is captured as that case's `errored` outcome (AC-20); it never aborts other cases.
- server → LLM provider: only through the engine, only during agent execution, never during
  scoring (AC-24).
- server ↔ database: cases stored next to findings with an optional link to the source
  finding; runs store snapshot, versions, status and per-case results.
- Failure contract to the client: start-run errors are synchronous 4xx (empty set, conflict,
  not found); execution failures are reported asynchronously through run status and reason.

```mermaid
sequenceDiagram
  participant U as User (client)
  participant S as Server
  participant DB as Postgres
  participant E as Review engine (reviewer-core)
  participant L as LLM provider

  U->>S: Start eval run for agent
  S->>DB: Freeze cases + config snapshot, versions; run = queued
  S-->>U: run id, status queued
  loop each case in snapshot
    S->>E: diff + PR meta + snapshot config
    E->>L: model call(s)
    L-->>E: raw findings
    E-->>S: grounded + dropped findings, tokens, cost
    S->>S: mechanical scoring (no LLM)
    S->>DB: per-case result, progress
  end
  S->>DB: aggregate metrics, status completed / completed_with_errors / failed
  U->>S: poll run status / history
  S-->>U: metrics, versions, cost
```

## Contracts

Shapes only; field names illustrative. Both client and server copies must be identical
(AC-40). The template's existing per-case run shape (one run row per case, mandatory case id)
does not fit a set-level run with a snapshot; the planner decides how to evolve it.

- **Expectation**: `kind` (`must_find` | `must_not_flag`), `file` (string), `start_line`
  (int ≥ 1), `end_line` (int ≥ start_line), `title?`, `severity?`, `category?`.
- **EvalCase** (server → client): `id`, `agent_id`, `name`, `input_diff`, `input_meta?`
  (`title?`, `body?`), `expectations` (Expectation[] ≥ 1), `notes?`, `source_finding_id?`,
  `created_at`, `updated_at`, `last_outcome?` (`passed` | `failed` | `errored` | `never_run`).
- **EvalCaseInput** (client → server): `name`, `input_diff`, `input_meta?`, `expectations`,
  `notes?`, `source_finding_id?`. Server assigns id, owner, timestamps, dataset version.
- **EvalCaseDraft** (server → client, from a finding): an EvalCaseInput plus `agent_id?`
  (absent when the review has no agent) and `existing_case_id?` (duplicate signal).
- **StartEvalRun** (client → server): agent id in the path; empty body.
- **EvalRun** (server → client): `id`, `agent_id`, `status` (`queued` | `running` |
  `completed` | `completed_with_errors` | `failed`), `failure_reason?`, `started_at`,
  `finished_at?`, `dataset_version`, `config_version`, `config_snapshot` (`provider`, `model`,
  `system_prompt`, `strategy`, `skills`: [{ `id`, `name`, `version` }]), `progress`
  (`done`, `total`), `metrics?` (`recall?`, `precision?`, `grounding_pass_rate?`,
  `invalid_citations`, `unlabeled`, `cases_passed`, `cases_scored`, `cases_errored`),
  `cost_usd?`, `duration_ms?`. Optional metric = not applicable.
- **EvalCaseResult** (server → client, per case in a run): `case_id`, `case_name`
  (from the snapshot), `outcome`, `error?`, `matched` / `missed` / `violated` expectations,
  `findings` (grounded), `dropped` (with reason), `tokens?`, `cost_usd?`, `duration_ms`.
- **EvalComparison** (server → client): the two EvalRun records; deltas are derivable by the
  client.
- **EvalDashboard** (server → client): per agent (`agent_id`, `name`, `model`, `latest_run?`,
  `trend`: recent metric points) and `recent_runs` across agents.

## Untrusted inputs

- **Case input diff and PR title/body** originate from third-party PR authors. They are sent to
  the model only through the review engine, which already wraps them as untrusted data before
  they reach the prompt; the eval pipeline must not build any prompt of its own and must not
  bypass that wrapping or the grounding gate.
- **Finding text** (title, rationale) used to pre-fill descriptive fields is model output
  derived from untrusted input: rendered as plain text only, never as HTML/markdown with raw
  HTML, never interpreted.
- **User-edited expectation JSON and case names/notes** are validated against the contract
  shape (AC-10, AC-11) and rendered as text.
- **Snapshotted system prompts** shown in the compare diff are rendered as plain text.

## Decisions (decided by user 2026-12-10)

All previously open questions are settled; there are no open questions left.

- D-1: A case holds a **list** of `must_find` and `must_not_flag` expectations (not exactly
  one).
- D-2: The ≥ 8 curated Security Reviewer cases ship as **seeded demo data** created by the
  existing idempotent seed command (`pnpm db:seed`); re-seeding does not duplicate them
  (AC-39).
- D-3: Eval runs do **not** inject repo-intel context or attached Project Context documents.
- D-4: Unlabeled findings are excluded from precision and reported as a separate count.
- D-5: Drafts built from accepted **and** dismissed findings stay unsaved until the user
  presses Save; the preview + Save is the user's confirmation of a dismissed finding's
  `must_not_flag` draft.
- D-6: A case's input is the whole PR diff the agent reviewed plus the PR title and body.
- D-7: Dataset version is a per-agent counter incremented by 1 on every case create, edit or
  delete.
- D-8: Linking/unlinking skills does **not** bump the agent's config version; the per-run
  config snapshot (AC-14) is sufficient to attribute skill changes.
- D-9: Limits are 1 MB per case input diff and 50 expectations per case; the performance
  budgets in *Non-functional* are accepted.
- D-10: Run history is kept indefinitely (no retention cap).
- D-11: Out of scope for v1: Promote, Run all agents, Run case, Run on save, the 30-day
  filter, the Stats and CI tabs, any LLM judge, and skill-owned cases.
