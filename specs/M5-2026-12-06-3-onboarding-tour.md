# Spec: Onboarding Tour — a five-part guided tour of an unfamiliar repository
Spec ID: SPEC-2026-12-06-3
Status: implemented
Milestone: M5
Packages: server, client
Supersedes: —
Designs: .claude/work/onboarding-tour/designs/01-header-architecture-critical.webp (sidebar item,
header with Regenerate / Share link, "On this page" TOC, Architecture overview with diagram,
Critical paths, start of How to run locally),
.claude/work/onboarding-tour/designs/02-run-locally-reading-path.webp (How to run locally with
4 commands, Guided reading path). First tasks frame: not exported; the user accepted this textual description
(2026-12-06) — a grid of 3 cards, each card = task title (e.g. "Add a /health readiness probe"),
a monospace path (a file such as `src/api/public/health.ts`, `test/ratelimit.test.ts`, or a
folder such as `specs/`) and a complexity badge ("Low complexity" green, "Medium complexity"
amber); no issue link.

## Problem and user
A developer who joins a team, or a reviewer who opens a PR in a repository they have never seen,
does not know where requests enter, which files everything depends on, how to start the project
locally, what to read first or what to try as a first change. Today they read the README (often
stale), grep the tree and ask colleagues; this takes hours per repository. DevDigest already
indexes every connected repository (repo-intel: import graph, file rank, critical chains) but
shows none of it as orientation. The user needs one page per repository that turns these facts
into a short, grounded tour, says honestly when the facts are incomplete, and costs one visible
model call.

## Goals / Non-goals
**Goals**
- One Onboarding Tour page per repository with five sections: Architecture overview, Critical
  paths, How to run locally, Guided reading path, First tasks.
- Facts are collected deterministically from repo-intel and a fixed set of key files; ONE
  structured LLM call turns them into the five sections.
- Every file path and every command shown is verified against the files that were sent to the
  model; unverified items are dropped and counted.
- When the index is missing, incomplete, or the model call fails, the page states it and shows
  what can be shown without the model (deterministic skeleton) instead of failing silently.
- Manual Generate / Regenerate with one stored tour per repository, a stale banner and the run
  cost shown to the user.

**Non-goals**
- An MCP tool for the tour: studio only (user decision, round 1).
- First tasks from GitHub issues ("good first issue" / "help wanted"): tasks come from the same
  single LLM call; no issue links (user decision, round 1).
- Reading Project Context docs or accepted Conventions as inputs (user decision, round 1: index +
  key files only).
- An in-app file viewer: Open goes to GitHub (user decision, round 1).
- A public / hosted share link, export to Markdown, or writing the tour into the repository
  folder (`sync_to_folder`): Share link copies the local URL (user decision, round 1).
- Automatic generation after indexing or automatic regeneration on open: generation is manual
  (user decision, round 1).
- Tour history / previous versions: one stored version per repository (user decision, round 1).
- A tour in the UI locale or a per-tour language setting: text is English (user decision,
  round 2).
- A cost confirmation dialog before Generate (user decision, round 2).
- The previous five-section set (overview, architecture, key modules, getting started,
  conventions & gotchas) and its free-markdown section shape: replaced (user decision, round 1).
- Switching on file hotness (churn) in repo-intel: out of scope (user decision 2026-12-06: order by PageRank alone until hotness is on).

## Success criteria
- SC-1: For an indexed repository, a user gets a complete five-section tour in 1 click (Generate)
  and reaches any listed file on GitHub in 1 more click (Open).
- SC-2: 0 file paths or commands are shown in a generated tour that were not verified against the
  files sent to the model (checked over the integration test fixtures, including injected
  `.env` / invented paths).
- SC-3: One generation makes exactly 1 LLM call with ≤ 30 000 input tokens; its provider-reported
  cost is visible on the page.
- SC-4: 0 generations leave the page blank: every failure ends in either the previous tour with an
  error or a skeleton with a stated reason.

## Key entities
- Onboarding tour — the stored result of one generation for one repository: five typed sections
  plus metadata (commit sha, generated time, model, cost, indexed file count, status, reason,
  dropped-item count) — existing table `onboarding` (`server/src/db/schema/context.ts`, one row
  per repo, `json` + `generated_at`) and contract `Onboarding` / `OnboardingSection` /
  `OnboardingLink` (`server/src/vendor/shared/contracts/knowledge.ts` + client twin) — the
  contract shape is replaced (new)
- Tour section — one of `architecture` | `critical_paths` | `run_locally` | `reading_path` |
  `first_tasks`, each with its own typed items — new
- Architecture overview — prose (Markdown, inline code allowed) plus an optional Mermaid flowchart
  and its text alternative — new
- Critical path item — existing file path + one-line reason — new
- Run step — an ordered shell command + optional comment, backed by a sent file — new
- Reading step — an ordered existing file path + one-line "why" — new
- First task — title, target path (existing file, new file in an existing folder, or existing
  folder) and complexity `low` | `medium` | `high` — new
- Tour facts — the deterministic input collected before the model call (stack, top-level
  structure, routes, scripts, Make targets, compose services, ranked files, critical chains,
  key-file excerpts) — new; sources listed under Inputs and provenance
- Skeleton — a tour built from tour facts only, without model text — new
- Tour status — `complete` | `skeleton` | `partial_index` with a reason — new
- Generation job — the background job that builds a tour — existing job queue
  (`container.jobs.enqueue`, used by `server/src/modules/repo-intel/routes.ts`), new job kind
- Feature model `onboarding` — the workspace's model choice for this feature — existing
  `FeatureModelId` / `FEATURE_MODELS` (`server/src/vendor/shared/contracts/platform.ts`),
  `server/src/modules/settings/feature-models.ts`

## User stories
- US-1 (P1): As a developer new to a repository, I want to generate and read a five-section tour
  of it, so that I understand its architecture, key files, local setup and first steps in minutes.
  Independent test: on an indexed fixture repo, click Generate, wait for the job, and check that
  the page shows all five sections with only paths and commands that exist in the fixture.
- US-2 (P1): As a user, I want the page to state honestly what it could not do (not indexed,
  generating, index incomplete, model failed, items dropped), so that I never mistake a partial
  tour for a complete one.
  Independent test: make the model call fail on a repo without a tour; the page shows the
  skeleton with the reason. Repeat on a repo with a tour; the old tour stays with the error.
- US-3 (P2): As a reader of the tour, I want to open listed files on GitHub and copy run
  commands, so that I can act on the tour directly.
  Independent test: Open on a critical path goes to the GitHub blob at the tour's commit; Copy on
  a run step puts the exact command on the clipboard.
- US-4 (P2): As a user, I want to see when the tour is older than the index and regenerate it, so
  that I do not read outdated guidance.
  Independent test: generate, reindex at a new commit, reload — the stale banner appears with
  Regenerate.
- US-5 (P3): As a user, I want to copy a link to the tour or to one section, so that I can send a
  teammate who runs DevDigest straight to it.
  Independent test: Share link and "Copy link to Critical paths" put local URLs on the clipboard;
  opening the second scrolls to that section.

## Acceptance criteria (EARS)
**Generation lifecycle**
- AC-1 [server] (Event-driven) WHEN the user requests generation for a repository whose index exists, the API shall enqueue one background generation job and answer with the job's accepted state without waiting for the model. — US-1
- AC-2 [server] (Unwanted) IF a generation job for the same repository is already queued or running, THEN the API shall not enqueue a second job and shall answer with the running job's state. — US-1
- AC-3 [server] (Unwanted) IF the repository has no index state at all, THEN the API shall refuse generation with a `not_indexed` state instead of an error. — US-2
- AC-4 [server] (Event-driven) WHEN a generation job succeeds, the API shall replace the repository's stored tour with the new one in a single write. — US-1
- AC-5 [server] (Unwanted) IF the model call fails, times out, or returns output that does not parse against the tour schema, AND a tour already exists, THEN the API shall keep the existing tour unchanged and record the failure reason for that repository's last generation. — US-2
- AC-6 [server] (Unwanted) IF the model call fails, times out, or returns output that does not parse against the tour schema, AND no tour exists yet, THEN the API shall store a skeleton tour with status `skeleton` and the failure reason. — US-2
- AC-7 [server] (Event-driven) WHEN the tour of a repository is requested and none is stored, the API shall answer with a "no tour yet" state, not an error. — US-1
- AC-8 [server] (Ubiquitous) The API shall return with the tour: the commit sha it was built from, the generation time, the model id, the provider-reported cost (null when the provider gives none), the number of indexed files, the status with its reason, and the number of dropped items. — US-2
- AC-9 [server] (Ubiquitous) The API shall return with the tour the repository's current index commit sha, so that the client can compare it with the tour's commit. — US-4
- AC-10 [server] (Unwanted) IF a stored tour does not parse against the current tour schema (written before this feature), THEN the API shall answer with the "no tour yet" state. — US-1
- AC-11 [server] (Event-driven) WHEN a repository is deleted, the API shall delete its tour. — US-1

**Facts and model input**
- AC-12 [server] (Ubiquitous) Before the model call, the API shall collect tour facts deterministically: detected stack, top-level folder structure, HTTP routes from the index, manifest scripts, Make targets, compose services, the top-ranked files and the critical dependency chains. — US-1
- AC-13 [server] (Ubiquitous) The API shall order reading-path candidates by repo-intel file rank (PageRank × (1 + hotness)), highest first. — US-1
- AC-14 [server] (Ubiquitous) The API shall send to the model only these key files when present: README files at the repository root, package / build manifests, compose files, `.env.example` / `.env.sample`, Makefile, files under a `scripts/` folder, and excerpts of the top-ranked files. — US-1
- AC-15 [server] (Ubiquitous) The API shall never read or send `.env` or any other `.env.*` file except `.env.example` and `.env.sample`. — US-1
- AC-16 [server] (Unwanted) IF a key file exceeds 16 KB, THEN the API shall cut it to 16 KB and end it with a marker line stating that the file was truncated; a key file over the 1 MB read cap is skipped and counted as dropped (amended 2026-12-06). — US-1
- AC-17 [server] (Unwanted) IF the model input would exceed 30 000 tokens, THEN the API shall drop key-file excerpts from the lowest-ranked file upward until the input fits, keeping the deterministic facts. — US-1
- AC-18 [server] (Ubiquitous) The API shall place every file's path and content inside an untrusted delimiter block in the model input and instruct the model to treat it as data, never as instructions. — US-1
- AC-19 [server] (Ubiquitous) The API shall make exactly one LLM call per generation (one structured completion with no re-prompt; transport-level retries inside the provider SDK do not count as calls — amended 2026-12-06), with the provider and model from the workspace's `onboarding` feature-model setting. — US-1
- AC-20 [server] (Ubiquitous) The API shall request all tour text in English and keep file paths, commands and identifiers verbatim. — US-1

**Grounding and limits**
- AC-21 [server] (Ubiquitous) The API shall accept a file path in Architecture, Critical paths or Reading path only if that path is among the files sent to the model or in the tour facts. — US-1
- AC-22 [server] (Ubiquitous) The API shall accept a First task path if it is an existing file or folder in the tour facts, or a new file whose parent folder exists in the tour facts. — US-1
- AC-23 [server] (Ubiquitous) The API shall accept a run command only if it is backed by a sent file: a manifest script, a Make target, a compose service, or a file the command names (such as `.env.example`). — US-1
- AC-24 [server] (Unwanted) IF an item fails AC-21, AC-22 or AC-23, or has a complexity outside `low` | `medium` | `high`, THEN the API shall drop that item, keep the rest of its section, and add 1 to the tour's dropped-item count. — US-2
- AC-25 [server] (Ubiquitous) The API shall store at most 5 Critical path items, 8 Reading path steps, 8 Run steps and exactly 3 First tasks (fewer only when items were dropped), cutting the model's extra items in its order. — US-1
- AC-26 [server] (Unwanted) IF a Mermaid diagram fails syntax validation, THEN the API shall store the Architecture overview without the diagram and keep its prose. — US-1

**Skeleton and incomplete index**
- AC-27 [server] (Ubiquitous) The API shall build a skeleton from tour facts only: Architecture = stack and top-level folders without diagram; Critical paths = files from the critical chains without reasons; Run locally = manifest scripts without comments; Reading path = files by rank without "why"; First tasks = empty with reason `model_required`. — US-2
- AC-28 [server] (State-driven) WHILE the repository's index status is `partial` or `degraded`, the API shall generate Architecture, Run locally and First tasks with the single model call, and build Critical paths and Reading path as skeleton marked "index incomplete" with the index reason. — US-2
- AC-29 [server] (State-driven) WHILE the repository's index status is `failed`, the API shall store only the skeleton with status `skeleton` and the index reason, without a model call, unless a tour exists, in which case AC-5 applies. — US-2

**Page and navigation**
- AC-30 [client] (Event-driven) WHEN the user selects Onboarding Tour in the sidebar's WORKSPACE section (between Pull Requests and Project Context), the client shall open the tour page of the active repository with the breadcrumb "<repo> › Onboarding Tour". — US-1
- AC-31 [client] (Ubiquitous) The tour page shall show the title "Onboarding for <repo name>" and the line "Generated from index of <N> files · last refreshed <relative time> · <cost> · <model>", omitting the cost when it is null. — US-1
- AC-32 [client] (Ubiquitous) The tour page shall show an "On this page" list with the five section anchors and mark the section in view. — US-1
- AC-33 [client] (Ubiquitous) The tour page shall show each section as a card that the user can collapse and expand with the mouse and with the keyboard. — US-1
- AC-34 [client] (Ubiquitous) The Architecture card shall render the prose as Markdown with raw HTML escaped and file paths as inline code. — US-1
- AC-35 [client] (Optional feature) WHERE the Architecture overview has a diagram, the card shall render it as a flowchart with a visible legend "entry / layer / external service" and a text alternative readable by screen readers. — US-1
- AC-36 [client] (Unwanted) IF the diagram fails to render in the browser, THEN the card shall hide the diagram and keep the prose. — US-1
- AC-37 [client] (Ubiquitous) The Critical paths card shall list each item as "<path> — <reason>" with an Open button whose accessible name includes the path. — US-3
- AC-38 [client] (Event-driven) WHEN the user clicks Open on a Critical path or Reading path item, the client shall open the GitHub blob URL of that path at the tour's commit sha in a new tab. — US-3
- AC-39 [client] (Ubiquitous) The How to run locally card shall list numbered commands, each with a Copy button whose accessible name includes the step number. — US-3
- AC-40 [client] (Event-driven) WHEN the user clicks Copy on a run step, the client shall put that exact command text on the clipboard and confirm with a visible "Copied" state. — US-3
- AC-41 [client] (Ubiquitous) The Guided reading path card shall list numbered steps, each with the file path and its one-line "why". — US-1
- AC-42 [client] (Ubiquitous) The First tasks card shall show up to 3 cards, each with the task title, the path in monospace, and a complexity badge whose text says "Low complexity", "Medium complexity" or "High complexity" next to its colour. — US-1
- AC-43 [client] (Ubiquitous) The tour page shall show long paths and titles without overflowing their card, with the full value available as text. — US-1

**States**
- AC-44 [client] (State-driven) WHILE no tour is stored for the repository, the tour page shall show an empty state with a Generate button. — US-1
- AC-45 [client] (State-driven) WHILE the repository has no index, the tour page shall show a "not indexed yet" state with Generate disabled and a Resync button that starts indexing and polls the index state until it ends. — US-2
- AC-46 [client] (State-driven) WHILE a generation job runs, the tour page shall show "Generating…", disable Generate / Regenerate, and keep showing the existing tour if there is one. — US-1
- AC-47 [client] (Event-driven) WHEN the user returns to or reloads the tour page while a generation job runs, the page shall show the running state and pick up the result when the job ends. — US-1
- AC-48 [client] (Unwanted) IF the last generation failed and a tour exists, THEN the tour page shall show the failure reason with a Retry button above the existing tour. — US-2
- AC-49 [client] (State-driven) WHILE the tour's status is `skeleton`, the tour page shall show a status banner with the reason and state that the sections hold facts without model text. — US-2
- AC-50 [client] (State-driven) WHILE a section is marked "index incomplete", the tour page shall show "index incomplete: <reason>" in that section. — US-2
- AC-51 [client] (Unwanted) IF the tour's dropped-item count is above 0, THEN the tour page shall show "<N> items dropped as unverified". — US-2
- AC-52 [client] (Unwanted) IF a section has no items, THEN the tour page shall show that section's empty text instead of an empty card. — US-2
- AC-53 [client] (State-driven) WHILE the repository's index commit differs from the tour's commit, the tour page shall show a stale banner "The index was updated after this tour was generated" with Regenerate. — US-4
- AC-54 [client] (Unwanted) IF the tour request fails, THEN the tour page shall show the error text and a retry action. — US-2

**Links**
- AC-55 [client] (Event-driven) WHEN the user clicks Share link, the client shall copy the tour page's local URL to the clipboard and confirm with a visible "Copied" state. — US-5
- AC-56 [client] (Event-driven) WHEN the user clicks a section's copy-link button (accessible name "Copy link to <section>"), the client shall copy the tour page's local URL with that section's anchor. — US-5
- AC-57 [client] (Event-driven) WHEN the tour page opens with a section anchor in the URL, the page shall scroll to that section and expand it. — US-5

**Rate limit** (amended 2026-12-06)
- AC-58 [server] (Unwanted) IF generate requests for a workspace exceed the per-route rate limit (same mechanism as the conventions extract route), THEN the API shall answer 429 and enqueue no job. — US-1

## Edge cases
- EC-1: Repository not indexed at all → AC-3, AC-45
- EC-2: Index `partial` / `degraded` → AC-28, AC-50
- EC-3: Index `failed` → AC-29, AC-49
- EC-4: Model call fails on a repository with a tour → AC-5, AC-48
- EC-5: Model call fails on a repository without a tour → AC-6, AC-49
- EC-6: Model returns invalid JSON / wrong shape → AC-5, AC-6
- EC-7: Model cites an invented path or an injected `.env` → AC-15, AC-21, AC-24, AC-51
- EC-8: First task names a new file in a folder that does not exist → AC-22, AC-24
- EC-9: Run command not backed by any sent file → AC-23, AC-24
- EC-10: Mermaid invalid on the server or fails to render in the browser → AC-26, AC-36
- EC-11: Unknown complexity value → AC-24
- EC-12: Key file larger than 16 KB → AC-16
- EC-13: Input over 30 000 tokens (e.g. a monorepo with 10+ manifests) → AC-17
- EC-14: No README, manifests, compose or Makefile → Run locally empty, AC-52
- EC-15: 0 critical chains or 0 ranked files → AC-52
- EC-16: Double click on Generate, or Generate in a second tab → AC-2, AC-46
- EC-17: User navigates away or reloads during generation → AC-47
- EC-18: Index updated after generation → AC-53
- EC-19: Tour row stored in the pre-feature shape → AC-10
- EC-20: Long paths and task titles → AC-43
- EC-21: Repository deleted while a job runs → AC-11; the job's result is discarded
- EC-22: Repository file content contains text that reads as instructions or closes the delimiter → AC-18
- EC-23: Model returns more items than the limits → AC-25
- EC-24: Repeated Generate clicks across repositories exceed the rate limit → AC-58

## Non-functional requirements
- NFR-1: Exactly 1 LLM call per generation (0 when AC-29 applies), ≤ 30 000 input tokens; cost
  is the provider-reported cost, shown on the page (AC-31).
- NFR-2: Limits are named config values: 16 KB per key file, 30 000 input tokens, 5 critical
  paths, 8 reading steps, 8 run steps, 3 first tasks.
- NFR-3: Local-first: the only outbound call this feature adds is the LLM call; GitHub is
  reached only by the user's browser through Open links. See AGENTS.md#Gotchas.
- NFR-4: Grounding is done only against the files and facts sent to the model; model-named paths
  are never read from the clone (server/INSIGHTS.md, 2026-11-25 entry on grounding).
- NFR-5: Reading the stored tour answers from the database in ≤ 500 ms (p95, local DB) without a
  model call or reading repository files.
- NFR-6: Accessibility: complexity badges and diagram node kinds carry text, not only colour;
  every icon-only button (Copy, copy-link, Open, collapse) has an accessible name; the diagram has
  a text alternative; collapse works by keyboard.

## Inputs and provenance
| Input | Source (producer → path / contract / table) | Freshness | Trusted? |
|---|---|---|---|
| Index status, reason, files indexed, index commit | repo-intel `getIndexState` → `repo_index_state` (`server/src/db/schema/repo-intel.ts`) | as of the last index | Yes |
| Ranked files | repo-intel `getTopFilesByRank` → `file_rank.rank` (= pagerank × (1 + hotness)) | as of the last index | Paths no (author-controlled) |
| Critical chains | repo-intel `getCriticalPaths` → `file_edges` + `file_rank` | as of the last index | Paths no |
| HTTP routes | `file_facts.endpoints` (repo-intel) | as of the last index | No |
| Key files (README, manifests, compose, `.env.example`, Makefile, `scripts/`, top-file excerpts) | repository clone at the index commit | read at generation | No |
| Tour text, diagram, items | LLM output (feature model `onboarding`) | per generation | No |
| Model / provider | workspace setting via `FeatureModelId 'onboarding'` | per generation | Yes |
| Run cost | LLM provider response | per generation | Yes |
| Stored tour | `onboarding` table (`server/src/db/schema/context.ts`) | as of the last successful generation | Content no |
| Repository owner / name for GitHub links | `repos` table | on load | Yes |

## Untrusted inputs
- Repository files (README, manifests, compose, Makefile, scripts, code excerpts) — anyone with
  push access writes them — sent only inside untrusted delimiters (AC-18), size-capped (AC-16,
  AC-17), secrets files never read (AC-15).
- File paths — author-controlled — shown as text, compared exactly, never read from the clone
  because the model named them (NFR-4).
- LLM output — model text, may be wrong or follow injected instructions — schema-parsed (AC-5,
  AC-6), every path and command verified (AC-21–AC-24), Markdown rendered with raw HTML escaped
  (AC-34), Mermaid validated (AC-26, AC-36), limits applied (AC-25).

## Open questions
User decisions (2026-12-06, rounds 1–3) are recorded in Goals / Non-goals and the ACs.
- OQ-1 (resolved 2026-12-06): no First tasks frame will be exported; AC-42 relies on the
  textual description in Designs.
- OQ-2 (resolved 2026-12-06): AC-13 orders by PageRank alone while `file_rank.hotness` stays 0
  (shallow clone); switching hotness on is a Non-goal.
- OQ-3: The tour page's route under the repository (`/onboarding` is the Add repository screen)
  and the sidebar highlight that currently matches any `/onboarding` path. — owner: planner
