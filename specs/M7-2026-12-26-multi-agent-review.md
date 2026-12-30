# Spec: Multi-Agent Review
Spec ID: SPEC-2026-12-26
Status: implemented
Milestone: M7
Packages: server, client
Supersedes: —
Designs: `.claude/work/multi-agent-review/designs/` — 01-pr-agent-picker.png (PR page dropdown),
02-configure-empty.png (Configure run, no PR), 03-configure-selected.png (Configure run, PR selected),
04-results-columns.png (Columns), 05-results-tabs.png (Tabs + detail). Exact visual match is not required.

## Problem and user
A reviewer who wants several opinions on a PR can today run one agent or all enabled agents, not a
chosen set. They do not see what a run will cost before starting it. The results are separate
reviews: the same problem found by two agents looks like two problems, and a disagreement between
agents is invisible. The reviewer compares the reviews by hand.

## Goals / Non-goals
**Goals**
- Pick up to 5 agents for a PR and see an approximate time and cost before the run.
- Run them in parallel as one multi-run with a permanent URL.
- Compare results side by side, or agent by agent, on one page.
- Show where agents flagged the same place in the code and where they did not agree.
- Open every agent's logs and trace from the same page.
- Keep it small: reuse the existing runs, reviews, findings, finding card and trace drawer.

**Non-goals**
- More than 5 agents in one multi-run, or a queue of waiting agents (user decision, round 2).
- Stop on the Multi-Agent Review page, and any fix of the existing cancellation (user decision,
  round 2). See "Known existing issue".
- An explanation for "did not flag": agents return no such data (user decision, round 1).
- LLM or embedding comparison of findings; configurable matching thresholds.
- Extending the run trace. Tokens for the system / memory / diff blocks, a structured list of
  findings rejected by grounding, and the cost of each call stay missing (user decision, round 1).
- A working Learn action: it needs the Memory feature.
- Reply to author; Compose Review drawer.
- Memory, Agent Performance and CI Runs pages and their sidebar entries; Per-Agent Stats.
- Filters, search or paging in the list of recent multi-runs; colour or icon settings in the agent editor.
- A lock against a second multi-run on the same PR; a new live event channel.
- Making the existing "all agents" form of `POST /pulls/:id/review` parallel, or limiting it to 5.
- Changing which review the PR Overview shows as the latest: it stays the newest one, which after a
  multi-run is the agent that finished last.
- Any change in `ci/` or `agent-runner/`.

## Success criteria
- SC-1: From an open PR page, a reviewer starts a multi-run with the preselected agents in 2 clicks.
- SC-2: For 3 agents that take about the same time, the multi-run takes at most 1.5 times the
  slowest agent's duration, excluding diff and intent preparation (today: about 3 times).
- SC-3: Comparing and grouping results makes 0 model calls.
- SC-4: From the results page, the logs of the shown agent open in 1 click.

## Key entities
- Multi-run — one start of a chosen set of agents on one PR — existing unused table
  `multi_agent_runs` (`server/src/db/schema/runs.ts`) and contract `MultiAgentRun`
  (`contracts/observability.ts`)
- Agent run — one agent's run — existing table `agent_runs`; **new**: optional link to its multi-run
- Column — one agent's result in a multi-run — existing contract `AgentColumn`
- Location group — findings of a multi-run about the same place in the code — existing contract
  `Conflict`; computed on read, never stored
- Take — one agent's verdict inside a location group — existing contract `ConflictTake`
- Agent estimate — average time and cost of an agent — **new**; computed on read

## User stories
- US-1 (P1): As a reviewer, I want to pick agents and start them from the PR page, so that I run only
  the reviews I need.
  Independent test: pick 2 agents on a PR; exactly those 2 run and the results page opens.
- US-2 (P2): As a reviewer, I want to choose a PR and agents with an estimate, so that I know the
  approximate time and cost before I start.
  Independent test: open Configure run, change the selection, and see the total change.
- US-3 (P1): As a reviewer, I want to watch and compare all agents on one page, so that I do not
  open separate reviews.
  Independent test: open a multi-run URL during and after the run, in both modes.
- US-4 (P1): As a reviewer, I want findings about the same place grouped with each agent's verdict,
  so that duplicates merge and disagreements are visible.
  Independent test: open a multi-run in which 2 agents flagged one line and a third did not.
- US-5 (P1): As a reviewer, I want to open each agent's logs and trace from the results page, so that
  I can check how it reached its result.
  Independent test: press "View trace" for a running agent and for a finished agent.

## Acceptance criteria (EARS)

### Picking agents and estimate
- AC-1 [client] (Event-driven) WHEN the user opens Run Review on the PR page, the dropdown shall list every agent with a checkbox and its estimated time, with the first 5 enabled agents in list order checked and disabled agents marked and unchecked. — US-1
- AC-2 [client] (Event-driven) WHEN the user presses "Run multi-agent review (N)" in the dropdown or on Configure run, the client shall start one multi-run with exactly the N selected agents (1 ≤ N ≤ 5) and open its results page. — US-1
- AC-3 [client] (State-driven) WHILE no agent is selected, no PR is selected, or the start request is in flight, the run button shall be disabled. — US-1
- AC-4 [client] (State-driven) WHILE 5 agents are selected, both pickers shall disable the unselected checkboxes and show a hint that at most 5 agents can run. — US-1
- AC-5 [client] (Unwanted) IF the start request fails, THEN the client shall show the error text and keep the selection. — US-1
- AC-6 [client] (Event-driven) WHEN the user opens Multi-Agent Review from the sidebar, the client shall show Configure run with a selector of the active repo's PRs and the "Pick a pull request first" state. — US-2
- AC-7 [client] (Event-driven) WHEN the user selects a PR on Configure run, the page shall show one card per agent with its name, description, automatic colour, shared icon, estimated time and cost, checked as in AC-1. — US-2
- AC-8 [server] (Ubiquitous) The API shall return for each agent the average duration and the average known cost of its up to 10 latest successful runs on its current provider and model, across all PRs of the workspace. — US-2
- AC-9 [client] (Event-driven) WHEN the selection on Configure run changes, the page shall show the sum of the selected agents' estimated costs as the total cost and the slowest selected agent's estimated time as the total time. — US-2
- AC-10 [client] (Unwanted) IF a selected agent has no time or cost history, THEN Configure run shall show "no data" for that value and mark the matching total as partial, or show the total as "no data" when no selected agent has that history, never as 0. — US-2

### Running
- AC-11 [server] (Event-driven) WHEN a valid start request arrives, the API shall create one multi-run with one linked agent run per distinct agent and return the multi-run without waiting for the agents to finish. — US-1
- AC-12 [server] (Unwanted) IF a start request names 0 or more than 5 distinct agents, THEN the API shall answer with a 4xx error and create no multi-run and no agent run. — US-1
- AC-13 [server] (Unwanted) IF a start or read request names a PR, agent or multi-run that is not in the caller's workspace, THEN the API shall answer with a 4xx error, return none of its data and create nothing. — US-1
- AC-14 [server] (Event-driven) WHEN the PR diff and intent of a multi-run are ready, the API shall start all its agents at once. — US-3
- AC-15 [server] (Event-driven) WHEN a multi-run starts, the API shall load the PR diff and resolve the PR intent once for all its agents. — US-3

### Results
- AC-16 [server] (Event-driven) WHEN the multi-run read is requested for a PR, the API shall return the requested multi-run, or the PR's latest one when no multi-run is named, with its columns and location groups. — US-3
- AC-17 [client] (Event-driven) WHEN the results page is opened for a PR without naming a multi-run, the page shall show the latest multi-run, or Configure run with that PR selected when there is none. — US-3
- AC-18 [client] (Ubiquitous) The results page shall offer a Columns / Tabs switch, keep the mode in the URL and use Columns when the URL names none. — US-3
- AC-19 [client] (State-driven) WHILE Columns mode is on, the page shall show one column per agent with its status (running, done, failed or cancelled), score, duration, cost and findings (severity, title, file and line), or its error text when the agent failed. — US-3
- AC-20 [client] (State-driven) WHILE Tabs mode is on, the page shall show one tab per agent and, for the selected agent, its summary and its findings in the existing finding card with confidence, suggested fix, Accept, Dismiss and Turn into eval case. — US-3
- AC-21 [client] (Ubiquitous) The finding detail on the results page shall show a disabled Learn button with a tooltip saying that it needs the Memory feature. — US-3
- AC-22 [client] (State-driven) WHILE any agent of the shown multi-run is running, the results page shall refresh the multi-run every 4 s. — US-3
- AC-31 [client] (State-driven) WHILE a PR that already has a multi-run is selected on Configure run, the page shall show a "View latest run" link that opens the results page of that PR's latest multi-run. — US-3
- AC-32 [server] (Event-driven) WHEN the multi-run history of a repo is requested, the API shall return the repo's 20 latest multi-runs of the caller's workspace, newest first, each with its PR, start time, number of agents, status (running, done or incomplete) and the sum of known costs. — US-3
- AC-33 [client] (Ubiquitous) Configure run shall list these multi-runs under "Recent runs", each as a link to its saved results, and hide the list when there are none. — US-3

### Where agents disagree
- AC-23 [server] (Ubiquitous) The API shall place two findings of a multi-run in the same location group when they match by the rule in "Matching rule", and shall place every finding in exactly one group. — US-4
- AC-24 [client] (Ubiquitous) The "Where agents disagree" block shall show, for each group and every agent of the multi-run, the highest severity that agent gave, "did not flag" when it finished without a finding in the group, or its status when it is running, failed or cancelled. — US-4
- AC-25 [client] (State-driven) WHILE "Show only conflicts" is on, the block shall hide every group in which all successfully finished agents gave the same severity. — US-4

### Agent logs
- AC-26 [client] (Event-driven) WHEN the user presses "View trace" in the column or tab of a running agent, the page shall open the existing run trace drawer for that run on the Live log tab, streaming its events. — US-5
- AC-27 [client] (Event-driven) WHEN the user presses "View trace" in the column or tab of a done, failed or cancelled agent, the page shall open the same drawer on the Trace tab, with the saved log on the Live log tab and Copy raw output in the footer. — US-5
- AC-28 [client] (Event-driven) WHEN a run finishes while its drawer is open, the drawer shall stay open on the current tab with its log lines still visible and make the saved trace available on the Trace tab. — US-5
- AC-29 [client] (Unwanted) IF a finished run has no saved trace, THEN the drawer shall show the existing "No trace available yet." text and the results page shall stay usable. — US-5
- AC-30 [client] (Ubiquitous) The PR page shall open the same shared drawer from Agent runs and from a `?trace=<run id>` URL with the same tabs, sections and Copy raw output as before this feature. — US-5

### Matching rule
Two findings match when all of these hold:
1. they are in the same file;
2. their line ranges share at least one line;
3. they have the same category, **or** their titles share at least 40% of the words of the shorter
   title (case and punctuation ignored, words shorter than 3 characters skipped).

Findings connected through a chain of matches form one group. No model call is made. The group's
title and line come from its highest-severity finding. Examples the rule must satisfy:

| Finding A | Finding B | Same group? |
|---|---|---|
| `a.ts:28` style "Extract magic number 3600" | `a.ts:28` bug "Magic number 3600" | Yes — similar title |
| `a.ts:52` bug "Retry-After header omitted on 429" | `a.ts:50-55` bug "429 body has no error code" | Yes — same category |
| `a.ts:52` bug "Retry-After header omitted on 429" | `a.ts:52` perf "Redis round-trip per request" | No — different problem |
| `a.ts:10-11` bug "Missing null check" | `a.ts:12` bug "Missing null check" | No — no shared line |
| `package.json:37` bug "Unused dependency `ms` added to package.json" | `package.json:37` style "Added `ms` dependency is not used anywhere in the diff" | Yes — similar title (2 of 5 words) |

## Edge cases
- EC-1: More than 5 agents are enabled → AC-1, AC-4
- EC-2: One agent fails, the others continue → AC-19, AC-24
- EC-3: Preparation of the diff fails → every agent is failed with the error text → AC-19
- EC-4: The server restarts during a multi-run → running agents become failed (existing behaviour)
  and may have no trace → AC-19, AC-29
- EC-5: A run of the multi-run is cancelled from the PR page → shown as cancelled; its trace may be
  saved later → AC-19, AC-24, AC-29
- EC-6: One agent has several findings in one group → its highest severity is shown → AC-24
- EC-7: Two multi-runs on the same PR at once → both run; the later one is the latest → AC-16
- EC-8: The agent was deleted after the run → its column stays, with a fallback name → AC-16, AC-19

## Non-functional requirements
- NFR-1: Reading a multi-run, its groups and the estimate makes 0 model calls and 0 GitHub calls.
- NFR-2: The multi-run start route has the same limit as `POST /pulls/:id/review`: 10 requests per minute.
- NFR-3: `POST /pulls/:id/review` does not change, because `devdigest-mcp` uses it. Its request and
  response stay as they are, and its "all agents" form still runs agents one after another with no
  limit on their number. Only multi-runs start agents at once.
- NFR-4: Existing `agent_runs` rows stay valid without a multi-run link. No backfill.
- NFR-5: Status, severity and agent identity are always shown as text, never by colour alone. The
  score ring, the mode switch and the toggle have screen-reader names.
- NFR-6: The results page opens an event stream only while a log drawer is open.

## Inputs and provenance
| Input | Source (producer → path / contract / table) | Freshness | Trusted? |
|---|---|---|---|
| Agents: name, description, enabled, model | agent editor → `Agent` (`contracts/knowledge.ts`) | current | yes (local user) |
| PR list | GitHub sync → `GET /repos/:repoId/pulls` | refreshed every 60 s while open | titles: no |
| Start / read multi-run | **new** routes; paths already named in `contracts/observability.ts`: `POST /pulls/:id/multi-agent-run`, `GET /pulls/:id/multi-agent` | on request; every 4 s while active | ids: validated |
| Estimate | **new** read over `agent_runs` (duration, cost, status, provider, model) | on page open | yes |
| Status, duration, cost, score, error | run executor → `agent_runs` | every 4 s while active | error text: no |
| Findings, summary | agent LLM output after grounding → `reviews`, `findings` | after the agent finishes | no |
| Live log | `GET /runs/:id/events` (in-memory replay buffer) | live | no |
| Trace | `GET /runs/:id/trace` → `run_traces` | after the run finishes | no |
| Accept / Dismiss | `POST /findings/:id/accept`, `/dismiss` | immediate | yes |
| Eval case draft | `GET /findings/:id/eval-draft` | on click, after Accept or Dismiss | no |

**Contract gaps** (both `vendor/shared` twins; only what the screens need):
- `AgentColumn.status` has no `cancelled`; the column has no error text.
- `AgentColumnFinding` lacks the end line, confidence, rationale, suggestion and accept / dismiss
  times that the finding card and the drawer need; `FindingRecord` already has them.
- `AgentColumn.agent_id` and `ConflictTake.agent_id` cannot be empty, but a deleted agent has none.
- `ConflictTake.note` is required, but "did not flag" has no note.
- New: the start request (list of agent ids) and the agent estimate.

**Claims in the request that the code contradicts:**
- "Agents already run in parallel" — they run one after another
  (`server/src/modules/reviews/run-executor.ts`). Isolation of context and failures is real.
- "The picker only passes the chosen set to `POST /pulls/:id/review`" — it accepts one agent or all.
- "The match rule is ready" — only same file + overlapping lines exists
  (`server/src/modules/evals/scoring.ts`); similarity is new.
- "The trace shows tokens per prompt block, rejected findings with reasons, and the cost of each
  call" — tokens exist only for skills and project docs, rejected findings only as log lines, and
  cost only as a run total.
- "Learn is a hook" — the server has no such route and there is no Memory module.

**Known existing issue (not fixed here):** a run cancelled from the PR page can probably be
overwritten as `done` later, because the cancel flag is cleared right after it is set
(`server/src/modules/reviews/service.ts`, `server/src/platform/sse.ts`). Found by reading the code,
not reproduced. This page shows whatever status is stored.

## Untrusted inputs
- PR titles — written by the PR author — escaped in the UI, never used as markup or a link target.
- Finding titles, rationale, suggestions and agent summaries — LLM output based on an untrusted
  diff — schema-parsed before saving (existing), shown as text or through the existing Markdown
  component. The matching rule only compares titles; it never follows them.
- Long finding titles — only the first 300 characters are compared.
- Live log, raw output, prompt blocks and error text — may repeat diff content — shown as plain text.
- Agent, PR and multi-run ids in requests and URLs — checked as ids and scoped to the workspace.

## Assumptions
Defaults that the approved plan did not spell out. The user can object to any of them.
- A-1: Similar titles = at least 40% of the shorter title's words (lowered from half by the user
  after a real run, 2026-12-26); matches chain into one group;
  only the first 300 characters of a title are compared.
- A-2: A flagging agent's take shows its finding's title as the note.
- A-3: Dismissed findings stay in the groups.
- A-4: Preselection and "Select all" take the first 5 enabled agents in list order. A disabled agent
  can be checked by hand. "Clear" removes every selection.
- A-5: Merged or closed PRs can be run, with the existing warning on the PR page.
- A-6: "Configure agents…" in the dropdown still opens the Agents page.
- A-7: The estimate excludes diff and intent preparation and is shown as approximate.
- A-8: The header's total time is the longest agent's duration, not the elapsed time; its total cost
  is the sum of known costs, marked as partial when one is missing.
- A-9: The Learn button appears only on the results page, not on the PR page.
- A-10: Findings in Columns are a compact list; actions are available only in Tabs.
- A-11: The existing events and trace routes keep their current access checks: they do not check
  the workspace today. AC-13 covers only the new routes.
- A-12: Agents of a multi-run also stay visible in Agent runs on the PR page.

## Open questions
- —
