# Spec: Recalculate PR intent from the UI
Spec ID: SPEC-2026-12-06
Status: approved
Milestone: M3
Packages: server, client
Supersedes: client/specs/M3-intent-layer.md (only Scope › Out "Recomputing intent from the UI"), server/specs/M3-intent-layer.md (only Scope › Out "POST recompute route")
Designs: — (no design; the UI shipped in commit 62abfcd, described from the code and `client/messages/en/prReview.json`)

## Problem and user
A reviewer reads the PR intent on the Overview tab before reading the diff. The intent is derived
by the review pre-step, so it goes stale when the author edits the PR title or description on
GitHub after the last review. Before this feature the only way to refresh it was a full, paid
review run with every enabled agent. A PR that was never reviewed showed no intent at all.
Commit 62abfcd (M3, PR #7) shipped an on-demand recalculation that both M3 specs listed as out of
scope. This spec makes that behaviour the agreed one, so the plan-verifier and the test-writer can
check the code against it. It also adds two copy changes.

## Goals / Non-goals
**Goals**
- Re-derive the PR intent on demand from the PR page, without a review run.
- Pick up an edited PR title and description from GitHub before deriving.
- Make the outcome visible: a new derivation, a cache hit (no model call), GitHub not reached, or a
  failure with the previous intent kept.
- New behaviour vs the shipped code: only AC-21 (not-refreshed toast copy) and AC-24 (empty-state
  copy). Every other AC describes behaviour shipped in 62abfcd.

**Non-goals**
- Picking up new commits, a moved head SHA or a changed diff. These arrive through PR sync or a
  review run, not through this action. Recalculate re-reads only the title and description (user
  decision, 2026-12-06).
- Blocking recalculation while a review run of the same PR is active. Both may run, and the last
  write wins (user decision, 2026-12-06).
- Aggregate tracking of intent spend (per PR, per workspace). The card footer shows only the cost
  of the derivation behind the shown intent (user decision, 2026-12-06).
- A separate reason for "not refreshed" (no token vs GitHub unreachable) in the response contract
  (rejected in favour of neutral copy, 2026-12-06).
- Editing the intent by hand.
- A recalculate tool in `devdigest-mcp`.
- Showing the recalculation's server log lines in the UI (no Live Log; there is no run).

## Success criteria
- SC-1: After the author edits a PR description on GitHub, a reviewer sees an intent derived from
  the new text on the Overview tab after 1 click and within 25 s (classifier timeout 20 s plus
  GitHub reads), with 0 review runs started.
- SC-2: Repeated clicks with unchanged inputs cost $0: each returns `cached: true` and makes
  0 classifier calls.
- SC-3: Every behaviour of the shipped recalculate route and button maps to an AC of this spec
  (0 unspecified behaviours left for plan-verifier).

## Key entities
- Intent recalculation — an on-demand derivation of the PR intent outside a review run — existing route `POST /pulls/:id/intent/recalculate` (server/src/modules/intent/routes.ts)
- PrIntentRecord — the stored, calibrated intent of a PR — existing contract `review-api.ts` in `server/src/vendor/shared/contracts/` and its client twin
- PrIntentRecalculateResponse — `{ intent, cached, pr_refreshed }` — existing contract `review-api.ts` (both twins)
- `cached` — true when the input hash matched the stored record and no classifier call was made — existing field
- `pr_refreshed` — true when the PR title and description were re-read from GitHub — existing field
- Input hash — sha256 over the intent inputs + provider + model + prompt version — existing column `pr_intent.input_hash`
- `pr_intent` — one intent row per PR — existing table
- `pull_requests.title` / `pull_requests.body` — stored PR text that the recalculation overwrites — existing table
- `review_intent` feature model — the model the classifier uses (Settings → Models) — existing
- Intent card — the Overview tab card with the intent and the Recalculate button — existing (`prReview.detail.intent.*` i18n keys)
- `usePrIntent` / `useRecalculateIntent` — client data hooks the card reads through — existing (client/src/lib/hooks/reviews.ts)

## User stories
- US-1 (P1): As a reviewer whose PR description was edited after the last review, I want to
  re-derive the intent from the PR page without a review run, so that the Intent card and the next
  review use the current description.
  Independent test: change the PR body on GitHub (mock), POST recalculate, and the returned and
  stored intent come from the new body, with no agent run created.
- US-2 (P2): As a reviewer, I want to see whether the recalculation made a model call, reached
  GitHub or failed, so that I know whether the card is current and do not pay twice.
  Independent test: render the card with each response or error and check the toast text and that
  the previous intent stays on error.
- US-3 (P3): As a reviewer on a PR that was never reviewed, I want to derive its intent from the
  empty Intent card, so that I can read the PR's purpose before I run a review.
  Independent test: with no `pr_intent` row, the empty card shows the Recalculate button and the
  new copy; one click fills the card.

## Acceptance criteria (EARS)
- AC-1 [server] (Event-driven) WHEN `POST /pulls/:id/intent/recalculate` is received for a PR of the caller's workspace, the API shall re-read the PR title and description from GitHub before deriving the intent. — US-1
- AC-2 [server] (Event-driven) WHEN the GitHub re-read succeeds, the API shall store the re-read title and description on the PR record and return `pr_refreshed: true`. — US-1
- AC-3 [server] (Unwanted) IF the GitHub re-read fails for any reason (no token configured, GitHub unreachable or rate-limited, PR not found), THEN the API shall derive the intent from the stored title and description and return `pr_refreshed: false`. — US-2
- AC-4 [server] (Ubiquitous) The API shall derive the recalculated intent with the same inputs, cache rule, signal grounding and confidence calibration as the review pre-step in `server/specs/M3-intent-layer.md` (Data sources, Confidence rule, Call sequence 3.1–3.9), using the stored head SHA, stored commits and the diff of the stored base/head. — US-1
- AC-5 [server] (Ubiquitous) The API shall not create an agent run, a run trace or Live Log events for a recalculation. — US-1
- AC-6 [server] (Event-driven) WHEN the computed input hash equals the stored record's `input_hash`, the API shall return the stored intent with `cached: true` and make 0 classifier calls. — US-2
- AC-7 [server] (Event-driven) WHEN no intent is stored for the PR, or the computed input hash differs from the stored one, the API shall make exactly 1 classifier call, persist the result and return it with `cached: false`. — US-1
- AC-8 [server] (Unwanted) IF the classifier does not answer within 20 s, THEN the API shall respond HTTP 504 with error code `intent_timeout` and keep the previously stored intent unchanged. — US-2
- AC-9 [server] (Unwanted) IF the classifier call fails or returns output that fails the classification schema, THEN the API shall respond HTTP 502 with error code `external_service_error` and `reason: llm_error`, without the provider's error text, and keep the previously stored intent unchanged. — US-2
- AC-10 [server] (Unwanted) IF no API key is configured for the `review_intent` model's provider, THEN the API shall respond with the `config_error` envelope and keep the previously stored intent unchanged. — US-2
- AC-11 [server] (Unwanted) IF the PR does not exist or belongs to another workspace, THEN the API shall respond HTTP 404 with error code `not_found` and make no GitHub or classifier call. — US-1
- AC-12 [server] (Unwanted) IF a client sends more than 5 recalculate requests within 1 minute, THEN the API shall reject the extra requests with HTTP 429 and make no GitHub or classifier call for them. — US-2
- AC-13 [server] (State-driven) WHILE a review run of the same PR is active, the API shall accept and process a recalculate request. — US-1
- AC-14 [server] (Ubiquitous) The API shall keep, per PR, the intent written last by any recalculation or review pre-step, with no locking or merging between concurrent writers. — US-1
- AC-15 [server] (Ubiquitous) The API shall store a recalculation's model cost in the intent record's `cost_usd` and shall not add it to any agent run's cost. — US-2
- AC-16 [client] (Ubiquitous) The Intent card shall show a "Recalculate" button with the tooltip "Re-read the PR title and description from GitHub and derive the intent again", both when an intent exists and in the empty state. — US-1
- AC-17 [client] (State-driven) WHILE a recalculate request is pending, the Intent card shall show the button disabled, with a loading indicator and the label "Recalculating…". — US-2
- AC-18 [client] (Event-driven) WHEN a recalculate request succeeds, the Intent card shall show the returned intent without a page reload. — US-1
- AC-19 [client] (Event-driven) WHEN a recalculate response has `pr_refreshed: true`, the PR page shall refetch the PR detail, so the shown title and description match the re-read ones. — US-1
- AC-20 [client] (Event-driven) WHEN a recalculate response has `pr_refreshed: true` and `cached: false`, the PR page shall show the success toast "Intent recalculated". — US-2
- AC-21 [client] (Event-driven) WHEN a recalculate response has `pr_refreshed: false`, the PR page shall show the info toast "PR text not refreshed from GitHub — intent derived from the stored PR text", whatever the value of `cached`. — US-2
- AC-22 [client] (Event-driven) WHEN a recalculate response has `pr_refreshed: true` and `cached: true`, the PR page shall show the success toast "PR text unchanged — intent is up to date". — US-2
- AC-23 [client] (Unwanted) IF a recalculate request fails (any HTTP error or network failure), THEN the PR page shall show an error toast with the error message from the response, and the Intent card shall keep showing the previous intent. — US-2
- AC-24 [client] (State-driven) WHILE the PR has no intent, the Intent card shall show the text "Intent is derived when a review runs, or click Recalculate". — US-3
- AC-25 [client] (Unwanted) IF loading the stored intent fails, THEN the Overview tab shall render the Intent card in its empty state with the Recalculate button. — US-3
- AC-26 [client] (Ubiquitous) The Intent card footer shall show the model and the `cost_usd` of the stored intent record, so after a cached recalculation it still shows the cost of the derivation that produced the shown intent. — US-2
- AC-27 [server] (Event-driven) WHEN a recalculation overwrites the intent while a review run of the same PR is active, the API shall leave that run's trace with the intent snapshot the run used. — US-1

## Edge cases
- EC-1: No intent stored yet (PR never reviewed) → AC-7, AC-16, AC-24
- EC-2: No GitHub token configured → AC-3, AC-21 (tickets also go unresolved with `no_github_token`, per AC-4)
- EC-3: GitHub down or rate-limited during the re-read → AC-3, AC-21
- EC-4: Description emptied on GitHub → AC-2 stores the empty text; AC-4 recalibrates (confidence capped at low)
- EC-5: No LLM key for the `review_intent` provider → AC-10, AC-23
- EC-6: Classifier slower than 20 s → AC-8, AC-23
- EC-7: Classifier returns invalid output → AC-9, AC-23
- EC-8: `review_intent` model changed in Settings since the last derivation → the input hash differs → AC-7
- EC-9: Double click → AC-17; two tabs or rapid repeats → AC-12, AC-14
- EC-10: A review run of the same PR is active → AC-13, AC-14, AC-27
- EC-11: New commits pushed since the last PR sync → Non-goal (stored head / commits / diff are used, AC-4)
- EC-12: Git diff of base…head unavailable in the clone → AC-4 (diff rebuilt from stored PR files, as in the review pre-step)
- EC-13: Loading the stored intent fails → AC-25
- EC-14: PR from another workspace or unknown id → AC-11
- EC-15: Closed or merged PR → AC-1 (no restriction by PR state)

## Non-functional requirements
- NFR-1: Model calls per recalculate request: at most 1 classifier call with the `review_intent` model, 0 on a cache hit (AC-6, AC-7).
- NFR-2: GitHub calls per request: 1 PR read plus at most 3 same-repo issue reads (limit from `server/specs/M3-intent-layer.md`, Data sources).
- NFR-3: Worst-case server time is bounded by the 20 s classifier timeout plus the GitHub reads; the client shows the pending state for the whole wait (AC-17).
- NFR-4: Local-first (root `AGENTS.md`, Gotchas): the only outbound calls are GitHub and the LLM provider. External links and other repositories are never fetched; model-cited paths are never read (`server/specs/M3-intent-layer.md`).
- NFR-5: The two new strings (AC-21, AC-24) replace the existing `prReview.detail.intent.recalculateNotRefreshed` and `prReview.detail.intent.empty` messages. No hard-coded copy (client `AGENTS.md`, Conventions).

## Inputs and provenance
| Input | Source (producer → path / contract / table) | Freshness | Trusted? |
|---|---|---|---|
| PR title, description | GitHub API PR read → `pull_requests.title` / `body` (fallback: the stored values) | live at the click; stored values when GitHub fails | no |
| Ticket title / body (≤ 3) | GitHub issues of the same repo, refs parsed from the PR body | live at the click | no |
| Spec / plan files (≤ 3) | blob at the stored head SHA → clone working tree → added file in the diff | stored head SHA | no |
| Branch, head SHA, base | `pull_requests` | last PR sync | branch: no; sha/base: yes |
| Commit messages (newest 20) | `pr_commits` | last PR sync | no |
| Changed paths, diff | git `base...head` in the clone, else stored PR files | last PR sync / clone | no |
| Provider / model | `review_intent` feature model (workspace override, else default) | at the click | yes |
| Classifier output | LLM provider, schema `PrIntentClassification` | per derivation | no |
| Stored intent, input hash, cost | `pr_intent` | last successful derivation | stored LLM-derived text: no; hash/cost: yes |
| Response flags | `PrIntentRecalculateResponse.cached` / `pr_refreshed` | per request | yes |
| Error code / message | API error envelope | per request | yes (server-generated, no provider text, AC-9) |

## Untrusted inputs
- PR title, description, ticket bodies, spec files, branch, commit messages and paths are author-controlled. They are size-capped, parsed by code only, wrapped as untrusted blocks for the classifier and never followed as instructions (rules in `server/specs/M3-intent-layer.md`, unchanged here). The recalculation also writes the re-read title and description to `pull_requests`, where every later consumer must keep treating them as untrusted.
- Classifier output (summary, scopes, signals, risk labels) is a model response to author-controlled input. It is schema-parsed and grounded/calibrated in code, and rendered as plain text on the Intent card. Refs are never rendered as links.
- Provider error text can carry request ids or key hints. It stays in the server log and never reaches the response or the toast (AC-9).

## Open questions
- —
