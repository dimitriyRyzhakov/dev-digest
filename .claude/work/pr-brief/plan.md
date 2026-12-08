# Plan: PR Brief — why + risk brief on the PR Overview tab
Slug: pr-brief · Packages: server, client · Spec: specs/M5-2026-12-07-pr-brief.md · Status: READY · Mode: multi · Revision of: —

## Context
Intent (M3), Smart Diff (M3) and Blast radius (M4) already exist, each in its own place. This spec adds a stored, on-demand PR Brief: one structured model call over prepared facts (no diff code) that returns a summary, Risk areas and Review focus. Results are grounded in code to PR files and the blast map, cached in the existing `pr_brief` table with the head SHA, and shown on Overview with navigation into Files changed. Both copies of the `PrBrief` contract are reshaped. No migration is needed: `pr_brief` (pr_id PK, json jsonb) already exists at server/src/db/schema/reviews.ts:97 and nothing writes to it today.

## Requirements check
| ID | Requirement (spec#Acceptance criteria unless noted) | Status | Steps · Tests | Note |
|---|---|---|---|---|
| R1 (AC-1) | no brief → block + "Generate brief" button | OK | S10, S11 · PrBriefCard.test | |
| R2 (AC-2) | no stored brief → "no brief", no model call | OK | S5, S6 · brief.it | `200 { brief: null }`, same as PrIntentResponse (intent/service.ts:87-91) |
| R3 (AC-3) | exactly one model call, store with head SHA | OK | S4, S5 · brief-service.test | `maxRetries: 0`, as onboarding/service.ts:198-206 (Decision D2) |
| R4 (AC-4) | shows result without reload | OK | S9, S10 · PrBriefCard.test | mutation onSuccess calls setQueryData |
| R5 (AC-5) | Intent + Blast cards side by side with the brief | OK | S11 · OverviewTab.test | existing columns, OverviewTab.tsx:52-63 |
| R6 (AC-6) | ≤600 chars summary, ≤6 risks, ≤5 focus items | OK | S3 · brief-domain.test | clip / slice after validation, not reject |
| R7 (AC-7) | risk title ≤80 + file[:line] | OK | S3 (clip), S10 · RTL | |
| R8 (AC-8) | focus `file:line — reason` (≤200), stored order | OK | S3, S10 · RTL | |
| R9 (AC-9) | focus order kept as the model returned it after filtering | OK | S3 · domain test | |
| R10 (AC-10) | drop items whose file is in neither the PR nor the blast map | OK | S3 · domain test | valid set = PR files ∪ blast changed_symbols.file ∪ downstream[].callers[].file |
| R11 (AC-11) | PR file + line outside changed hunks → line empty | OK | S3, S4 · domain test | hunks from UnifiedDiff `newStart/newLines` (vendor/shared/adapters.ts:179-180); never sent to the model |
| R12 (AC-12) | blast-only file → first caller line | OK | S3 · domain test | |
| R13 (AC-13) | focus click, PR file → Files changed shows the file | OK | S12 · DiffTab / PrDetailView tests | URL `?tab=diff&file=<path>&line=<n>` (OQ-2, see Contracts) |
| R14 (AC-14) | blast-only file → GitHub blob at head SHA (+line) | OK | S10 · RTL | `githubBlobUrl` client/src/lib/github-urls.ts:24 |
| R15 (AC-15) | Overview shows the stored brief | OK | S9, S10 | |
| R16 (AC-16) | read returns stored brief, no call, whatever the SHA | OK | S5 · brief.it | |
| R17 (AC-17) | refresh button → new generation | OK | S10 | |
| R18 (AC-18) | while running, no second model call for that PR | OK | S5 · service test | Decision D1: single-flight join |
| R19 (AC-19) | >5 requests/min → rate-limit error | OK | S6 · brief.it (NODE_ENV=development) | same config as intent/routes.ts:25; server/INSIGHTS 2026-12-07 |
| R20 (AC-20) | no intent / blast unavailable or degraded → still generate + missing inputs | OK | S4, S5 · service test | |
| R21 (AC-21) | stale intent → sent marked stale + "intent stale" | OK | S3, S4 | compare `PrIntentRecord.head_sha` with the pull's headSha |
| R22 (AC-22) | missing inputs named in text | OK | S10 | one i18n key per enum value |
| R23 (AC-23) | no key / call fails / schema fails → reason, store nothing, keep old | OK | S5 · service test | error mapping as intent/service.ts:131-147 |
| R24 (AC-24) | client shows reason + "Try again", keeps previous brief | OK | S10 · RTL | |
| R25 (AC-25) | buttons disabled while running | OK | S9, S10 | shared mutationKey + `useIsMutating` (in-tab; after a reload a click joins the running generation per D1) |
| R26 (AC-26) | model, USD cost, tokens in/out shown | OK | S1, S10 | |
| R27 (AC-27) | 0 changed files → empty lists + "no changed files" | OK | S3, S5 | |
| R28 (AC-28) | one log line: PR, model, tokens, cost, dropped | OK | S5 | |
| R29 (AC-29) | only listed facts; never hunk bodies | OK | S3, S4 · domain test asserts no hunk text | |
| R30 (AC-30) | over 8,000 tokens → cut specs, issue, description, callers, stats | OK | S3 · domain test | Decision D4: drop the whole category, in order |
| R31 (AC-31) | provider/model from `risk_brief` | OK | S7 | `risk_brief` exists, platform.ts:17,60 |
| R32 (AC-32) | validate `{summary, risks[], review_focus[]}` before filter/store | OK | S3 (BriefDraft), S5 | |
| R33 (AC-33) | both PrBrief copies reshaped; intent/blast/history removed | OK | S1, S8 | today: brief.ts:222-228 in both copies |
| R34 (AC-34) | stale → "generated for commit <short SHA>" | OK | S10 | compare with `pr.head_sha` (PrDetailView.tsx:112) |
| R35 (AC-35) | focus with line → scroll the line into view | OK | S12 | |
| R36 (AC-36) | severity icon colour + text / accessible name | OK | S10 | client/INSIGHTS 2026-11-20 |
| R37 (AC-37) | verdict banner + score above the brief summary | OK | S11 | `LatestVerdict` already on Overview, OverviewTab.tsx:25-51; it moves inside the brief block per design 3.webp |
| R38 (AC-38) | expand risk → explanation | OK | S10 | |
| R39 (AC-39) | risk file click = focus click | OK | S10 | |
| R40 (AC-40) | file not in diff → "File not in this PR's diff" | OK | S12 | |
| R41 (AC-41) | skeleton during first generation | OK | S10 | |
| E1–E18 | spec#Edge cases | OK | mapped through the AC refs in the spec | E18 (history) is a Non-goal |
| N1 | ≤8,000 input tokens (server tokenizer), exactly 1 call | OK | S3, S4, S7 | `container.tokenizer` (container.ts:316); Decision D2 on transport retries |
| N2 | outbound calls only GitHub + LLM | OK | S4 | |
| N3 | all strings from brief.json, incl. refresh aria-label | OK | S10, S11 | |
| N4 | severity not shown by colour alone | OK | S10 | |
| N5 | 5 generations/min | OK | S6 | |
| U1 | PR title/description/issue/docs → `wrapUntrusted`, size-limited | OK | S3, S4 | wrap injected as a dep (server/INSIGHTS 2026-12-07) |
| U2 | intent text, blast names/paths → inside the wrapper | OK | S3 | server/INSIGHTS 2026-11-28 (derived ≠ trusted) |
| U3 | paths shown as plain text; URL-encoded in GitHub links | OK | S10 | `encPath` in github-urls.ts:8 |
| U4 | model response: schema, file check, length limits, plain text | OK | S3, S10 | no Markdown rendering |

## Clarifying questions
—

## Decisions
- D1: AC-18, what does a concurrent second Generate request get? → Option A: it joins the in-flight generation for that PR (in-process single-flight) and gets the same result. No second model call. (2026-12-07)
- D2: Does a Zod-failure re-ask or a transport retry count as a second model call? → `maxRetries: 0` (no Zod re-ask). Transport `withRetry` counts as the same single call. No new LLM port option. (2026-12-07)
- D3: `BRIEF_LIMITS.explanationChars` → 400 (clip). (2026-12-07)
- D4: AC-30 "cut" → drop the whole input category, in the spec's order. (2026-12-07)
- D5: Execution mode → multi: slice A (server) and slice B (client) in parallel, then integration-checker. (2026-12-07)
- D6: Scope → deliver P1–P3 in this run (all 12 steps), no phase split. (2026-12-07)

## Research needed
—

## Recommendations
- Delete the now-unused `Risk` / `Risks` schemas (brief.ts:151-167; a grep found no consumers outside the contract and the index.ts comment). Why: they are dead code and could be confused with the new `BriefRisk`. spec change: no.
- State in the spec that AC-30 "cut" means dropping the whole input category (D4) and that AC-6 clips rather than fails. Why: records the decision for later readers. spec change: yes.

## Constraints
- routes → service → repository; the service takes a deps object of ports wired in `container.ts`; never the whole Container — onion-architecture › HIGH ports and DI.
- A module never imports another module's internals. Intent, blast, smart-diff and project-context are reached through their services as ports wired in container — onion-architecture › CRITICAL.
- `domain.ts` stays pure and cannot import `platform/prompt.ts#wrapUntrusted` → inject `wrap` as a dep — server/INSIGHTS.md 2026-12-07.
- No `import type` from the module's own `types.ts` in domain.ts; declare structural input types there — server/INSIGHTS.md 2026-12-02.
- Errors are AppError subclasses. Raw provider messages go to the log only; the client gets a stable reason — intent/service.ts:143-147.
- Ground model-named paths only against data already in hand (PR files, blast map). Never read a model-named file — server/INSIGHTS.md 2026-11-25.
- Clip untrusted text before any regex — server/INSIGHTS.md 2026-11-28 (ReDoS).
- `.default()` fields come back `T | undefined` from completeStructured, so restate them — server/INSIGHTS.md 2026-11-28.
- `config.rateLimit` is off in test apps: the 429 test builds the app with `NODE_ENV=development` — server/INSIGHTS.md 2026-12-07.
- Container helpers take a narrow `{ db }` to avoid lint:arch cycles — server/INSIGHTS.md 2026-11-25.
- Contract change goes to both `server/src/vendor/shared/contracts/brief.ts` and `client/src/vendor/shared/contracts/brief.ts`, identical — AGENTS.md#Gotchas; routing.md HIGH.
- jsonb read → parse with Zod in the repository; a row that fails the parse reads as "no brief" — onion › parse at the edge.
- Client: data only through `src/lib/hooks/reviews.ts` + `reviewKeys`; component = folder; strings via next-intl; runtime values from the contract file, not the barrel — client/AGENTS.md; client/INSIGHTS 2026-11-20.
- Per-severity UI iterates `RiskSeverity.options`, colours only from `SEV` — client/INSIGHTS 2026-11-20.
- Long paths are cut at the start with the full path in `title` / accessible name — client/INSIGHTS 2026-11-25 (EC-17).
- Scroll target on the PR page: `<main>` scrolls and the header is sticky → `scroll-margin-top: var(--pr-header-h, 0px)` — client/INSIGHTS 2026-11-28.
- RTL: `fireEvent`, not user-event — client/INSIGHTS 2026-11-28.
- `useEffect` only for the DOM scroll (an external system) — react-best-practices › Hooks.
- No migration and no `.github/workflows` change — AGENTS.md#Do not touch.

## Contracts
- @devdigest/shared `contracts/brief.ts` (server canonical + client copy, identical):
  - `BriefRisk = { title: string; file: string; line: number | null; severity: RiskSeverity; explanation: string }`
  - `ReviewFocusItem = { file: string; line: number | null; reason: string }`
  - `BriefMissingInput = enum['no_intent','intent_stale','blast_unavailable','blast_degraded','no_changed_files','specs_cut','issue_cut','description_cut','callers_cut','stats_cut']`
  - `PrBrief = { summary: string; risks: BriefRisk[]; review_focus: ReviewFocusItem[]; head_sha: string; missing_inputs: BriefMissingInput[]; model: string; cost_usd: number | null; tokens_in: number; tokens_out: number; generated_at: string }`. `intent`, `blast` and `history` are removed. `Intent`, `BlastRadius` and `PrHistory` stay (other consumers).
  - `PrBriefResponse = { brief: PrBrief | null }`. Update the `index.ts` doc comment (server + client `vendor/shared/index.ts:6`).
  - `client/src/lib/types.ts:37` re-export of `PrBrief` keeps working.
- DB schema / migration: — (`pr_brief.json` holds `PrBrief`).
- API:
  - `GET /pulls/:id/brief` → `200 PrBriefResponse`, DB only. 404 when the PR is not in the workspace.
  - `POST /pulls/:id/brief` → `200 PrBriefResponse` (brief set), synchronous, rate limit `{ max: 5, timeWindow: '1 minute' }`. A concurrent POST for the same PR joins the in-flight promise (D1). Failures use the AppError envelope (`llm_error` 502 / missing key as the LLM factory throws it / `brief_timeout` 504). Nothing is stored on failure.
- Server-only model schema (brief/domain.ts, not shared): `BriefDraft = { summary: string; risks: {title, file, line: int | null, severity: RiskSeverity, explanation}[]; review_focus: {file, line: int | null, reason}[] }`. No `.max()` on lengths or array sizes (clipped in code). `nullable`, not `optional`, for strict json_schema (openai.ts:105 `strict: true`).
- Client URL state (OQ-2): `/repos/:repoId/pulls/:number?tab=diff&file=<encodeURIComponent(path)>&line=<n>`. `file` and `line` are read only when `tab=diff`; switching tabs clears both.

## Steps
### S1 Reshape the PrBrief contract (server canonical)
- Covers: R33, R26, R20 · Package / layer: server · Domain (vendor/shared)
- Files: modify server/src/vendor/shared/contracts/brief.ts, server/src/vendor/shared/index.ts (comment)
- Skills for implementer: onion-architecture, zod, security
- Depends on: —
- Done when: `PrBrief` has exactly the fields in Contracts; `PrBriefResponse`, `BriefRisk`, `ReviewFocusItem`, `BriefMissingInput` are exported; `pnpm typecheck` is green.
- Tests: — (covered by S3/S5)
- Verify: `cd server && pnpm typecheck` · when `mcp/node_modules` exists: `cd mcp && npm run typecheck`

### S2 Ports for the brief's inputs: project-context repo docs + intent linked issues
- Covers: Inputs (attached specs, issue text), R30 · Package / layer: server · Application (`project-context/service.ts`, `intent/service.ts`) + Infrastructure (`project-context/repository.ts`)
- Files:
  - modify server/src/modules/project-context/ports.ts: `AttachmentStore.agentsWithPaths(repoId): Promise<{id,name,paths}[]>`
  - modify project-context/repository.ts: implement it
  - modify project-context/service.ts: new public `resolveRepoDocs(input: { repo: {id,owner,name,clonePath}; base: string }, log): Promise<ResolvedProjectContext>`, which reuses the read/plan code of `resolveForRun` (service.ts:185-235) through an extracted private helper, with `resolveForRun` behaviour unchanged
  - modify intent/service.ts: new public `linkedIssues(repo: IntentRepoRef, pull: {number; body: string | null}, log: IntentLog)` that wraps `parseTicketRefs` + the private `fetchTickets` (service.ts:162,186,376)
- Skills for implementer: onion-architecture, drizzle-orm-patterns (repository), security
- Depends on: —
- Done when: both methods exist. Existing project-context and intent tests stay green. A new unit test shows docs of two agents deduped by path, read at the base-branch SHA.
- Tests: extend server/test/project-context-service.test.ts (two agents, shared path → one doc) · owner: implementer
- Verify: `cd server && pnpm typecheck && pnpm lint:arch && pnpm exec vitest related --run --exclude '**/*.it.test.ts' src/modules/project-context/service.ts src/modules/intent/service.ts`

### S3 brief domain: facts, budget, prompt, grounding (pure)
- Covers: R6–R12, R21, R27, R29, R30, R32, U1, U2, U4, N1 · Package / layer: server · Domain `modules/brief/domain.ts` + `constants.ts`
- Files:
  - create server/src/modules/brief/constants.ts: `BRIEF_LIMITS` = summaryChars 600, risks 6, focus 5, titleChars 80, reasonChars 200, explanationChars 400 (D3), inputTokens 8000, per-input char caps, timeoutMs
  - create server/src/modules/brief/domain.ts with:
    - `BriefDraft` (Zod)
    - `BriefFacts` (structural types: intent + stale flag, blast summary/symbols/callers, per-file stats, smart-diff roles, title, description, issues, specs)
    - `fitBriefBudget(facts, count, render): { facts; cut: BriefMissingInput[] }`: drops whole categories in the AC-30 order (D4)
    - `buildBriefMessages({ systemPrompt, facts, wrap })`: every PR / issue / doc / intent / blast string goes inside `wrap`; no hunk bodies
    - `groundBrief(draft, { prFiles: Set; hunks: Map<path, [start, end][]>; blastFiles: Map<path, firstCallerLine | null> }): { risks; review_focus; dropped }`
    - `clipBrief`
  - create server/src/prompts/brief.system.md (instructions only: JSON shape, ≤6 risks, ≤5 focus ordered most-important-first, cite only listed files)
- Skills for implementer: onion-architecture, zod, security
- Depends on: S1
- Done when: the domain imports only zod, `@devdigest/shared` and its own constants (lint:arch `domain-pure` green). The tests below pass.
- Tests: server/test/brief-domain.test.ts: drop an unknown file (E6); a line outside the hunks → null (E7); blast-only file → first caller line; caps and clips (E8); budget cut order, each cut listed (E12); 0 files → empty lists; rendered messages contain no hunk text and wrap untrusted blocks · owner: implementer
- Verify: `cd server && pnpm typecheck && pnpm lint:arch && pnpm exec vitest related --run --exclude '**/*.it.test.ts' src/modules/brief/domain.ts`

### S4 brief ports + repository
- Covers: R2, R3, R16, R23 · Package / layer: server · Application (`ports.ts`) + Infrastructure (`repository.ts`)
- Files:
  - create server/src/modules/brief/ports.ts:
    - `BriefStore { getPullContext(ws, prId) → { pull: {id, number, title, body, headSha, base}, repo: {id, owner, name, fullName, clonePath}, files: {path, additions, deletions}[] } | undefined; get(prId): PrBrief | undefined; save(prId, brief) }`
    - `BriefDeps { store; intent(ws, prId) → PrIntentRecord | null; blast(ws, prId, log) → BlastRadius (may throw); smartDiff(ws, prId) → SmartDiff | null; hunks(ctx) → UnifiedDiff; issues(repo, pull, log); specs(repo, base, log) → {path, text}[]; tokens: {count}; resolveModel(ws); llm(provider); systemPrompt(); wrap; timeoutMs; now? }`
  - create server/src/modules/brief/repository.ts: Drizzle on `pullRequests`, repos, pr_files, `prBrief`; `get` parses json with `PrBrief.safeParse` → undefined on failure; `save` upserts on pr_id
- Skills for implementer: onion-architecture, drizzle-orm-patterns, zod, security
- Depends on: S1
- Done when: there is no drizzle import outside repository.ts and `pnpm lint:arch` is green. Note: the implementer confirms the `pr_files` column names in `db/schema`.
- Tests: covered by S6 .it
- Verify: `cd server && pnpm typecheck && pnpm lint:arch`

### S5 BriefService use cases
- Covers: R2, R3, R16, R18, R20, R21, R23, R27, R28, R31, R32 · Package / layer: server · Application `modules/brief/service.ts`
- Files: create server/src/modules/brief/service.ts with `class BriefService`:
  - `get(ws, prId): PrBriefResponse`: 404 when the PR is missing; DB only.
  - `generate(ws, prId, log): PrBriefResponse`:
    - single-flight per PR via `Map<prId, Promise>`: a concurrent call returns the same promise (D1); the entry is removed in `finally`
    - collect facts in parallel, each failure isolated: intent → `no_intent` / `intent_stale`; blast throw → `blast_unavailable`; `degraded` → `blast_degraded`; 0 files → `no_changed_files`
    - fit the budget
    - ONE `llm.completeStructured({ model, schema: BriefDraft, schemaName: 'PrBriefDraft', messages, temperature: 0, maxRetries: 0, timeoutMs, sessionId })` (D2)
    - groundBrief + clip; save with `head_sha = pull.headSha`, `generated_at`
    - one result log line (PR, model, tokensIn, tokensOut, cost, dropped)
    - failure → store nothing, rethrow AppError, else `ExternalServiceError` `{reason:'llm_error'}` / timeout AppError `brief_timeout`
- Skills for implementer: onion-architecture, security
- Depends on: S3, S4
- Done when: the service tests below pass.
- Tests: server/test/brief-service.test.ts with in-memory fakes + `MockLLMProvider` from src/adapters/mocks.ts:
  - exactly 1 `completeStructured` call with `maxRetries: 0`
  - two concurrent `generate` calls → 1 call, same result
  - LLM throws → `save` not called and the old brief is kept (E9/E10)
  - no intent + blast throws → both missing inputs listed
  - stale intent → `intent_stale`
  - all items dropped → empty lists, dropped counted (E11)
  - owner: implementer
- Verify: `cd server && pnpm typecheck && pnpm lint:arch && pnpm exec vitest related --run --exclude '**/*.it.test.ts' src/modules/brief/service.ts`

### S6 Routes + module registration
- Covers: R2, R16, R19, N5 · Package / layer: server · Presentation `modules/brief/routes.ts`, composition `modules/index.ts`
- Files:
  - create server/src/modules/brief/routes.ts: GET + POST `/pulls/:id/brief`, `IdParams`, `getContext`, POST `config.rateLimit {max:5,timeWindow:'1 minute'}`, request-log adapter as in intent/routes.ts:34-50 with `feature: 'pr_brief'`
  - modify server/src/modules/index.ts: one entry (the implementer confirms the entry format)
  - server/README.md: API map row
- Skills for implementer: onion-architecture, fastify-best-practices, zod, security
- Depends on: S5, S7
- Done when: the routes have one service call each and no `container.db`. The .it tests pass.
- Tests: server/test/brief.it.test.ts:
  - GET with no row → `{brief:null}` and no LLM call
  - POST → stored row with head_sha; GET returns it
  - change the PR's head_sha → GET still returns it, no call
  - 6th POST in a minute → 429 (app built with NODE_ENV=development)
  - owner: implementer (happy path + 429); test-writer for extra edges
- Verify: `cd server && pnpm typecheck && pnpm lint:arch && pnpm exec vitest run test/brief.it.test.ts` (Docker)

### S7 Container wiring
- Covers: R31, N1, U1 · Package / layer: server · Composition root `platform/container.ts`
- Files: modify server/src/platform/container.ts (`get briefService()`):
  - `store: new BriefRepository(this.db)`, `intent: intentService.get`, `blast: blastService.getBlast`, `smartDiff: smartDiffService.get`, `issues: intentService.linkedIssues`, `specs: projectContextService.resolveRepoDocs`
  - `hunks`: same loader as intentService (container.ts:211-219)
  - `tokens: this.tokenizer`
  - `resolveModel` via `getFeatureModelOverride(this, ws, 'risk_brief') ?? defaultFeatureModel('risk_brief')` (pattern container.ts:206-208)
  - `systemPrompt: () => loadPromptTemplate('brief.system.md')`, `wrap: wrapUntrusted`
- Skills for implementer: onion-architecture, fastify-best-practices, security
- Depends on: S2, S5
- Done when: `pnpm lint:arch` shows no new cycle.
- Tests: via S6
- Verify: `cd server && pnpm typecheck && pnpm lint:arch`

### S8 Client contract copy
- Covers: R33 · Package / layer: client · L0 `src/vendor/shared`
- Files: modify client/src/vendor/shared/contracts/brief.ts (identical to S1), client/src/vendor/shared/index.ts comment
- Skills for implementer: zod, security
- Depends on: — (shape fixed in Contracts)
- Done when: the file is byte-identical to the server copy; `pnpm typecheck` is green.
- Tests: —
- Verify: `cd client && pnpm typecheck`

### S9 Hooks: brief query + generate mutation
- Covers: R4, R15, R17, R25 · Package / layer: client · L3 `src/lib/hooks/reviews.ts`
- Files: modify client/src/lib/hooks/reviews.ts:
  - `reviewKeys.brief(prId)`, `reviewKeys.briefGenerate(prId)` (mutation key)
  - `usePrBrief(prId)` → GET
  - `useGenerateBrief(prId)` → POST, `mutationKey`, onSuccess `setQueryData`
  - `useBriefGenerating(prId)` via `useIsMutating({mutationKey})`
- Skills for implementer: frontend-architecture, react-best-practices, next-best-practices, security
- Depends on: S8
- Done when: the hooks exist; no key arrays outside `reviewKeys`.
- Tests: extend client/src/lib/hooks/hooks.test.tsx (GET path, POST updates the cache) · owner: implementer
- Verify: `cd client && pnpm typecheck && pnpm exec eslint --no-warn-ignored src/lib/hooks/reviews.ts && pnpm exec vitest related --run src/lib/hooks/reviews.ts`

### S10 PrBrief block components
- Covers: R1, R4, R7, R8, R14, R17, R22, R24–R26, R34, R36, R38, R39, R41, N3, N4, U3, U4 · Package / layer: client · L4 route-private `pulls/[number]/_components/`
- Files: create these folders (`Name.tsx`, `constants.ts`, `helpers.ts`, `styles.ts`, `index.ts` + tests):
  - `PrBriefCard/`: header "PR Brief", verdict slot (children), summary, meta model / $cost / in→out tokens, stale marker, missing inputs, Generate / refresh (icon-only, aria-label from i18n), error + Try again, skeleton
  - `BriefRiskList/`: severity icon + text/aria, title, `file[:line]` button, expandable explanation
  - `ReviewFocusList/`: `file:line — reason` buttons
  - helpers (L1): `formatRef`, `shortSha`, `isStale`, `targetOf(file, prFiles) → 'diff' | 'github'`
  - modify client/messages/en/brief.json: add keys (title, generate, refresh aria, generating, staleFor, model/cost/tokens, riskAreas, reviewFocus, missing.<enum>, failed, tryAgain, severity.<level>, noFocus). The obsolete `block.*` / `unavailable*` keys stay unless unused.
  - GitHub links: reuse `githubBlobUrl` the same way BlastTree caller links do (the implementer confirms BlastTree's link helper)
- Skills for implementer: frontend-architecture, react-best-practices, next-best-practices, security (+ react-testing-library for tests)
- Depends on: S9
- Done when: the components render from props + hooks only; every string comes from `brief`; text is plain (no markdown).
- Tests: PrBriefCard.test.tsx (no brief → Generate; generate success → lists; failure → reason + Try again with the old brief kept; stale marker; missing inputs named), BriefRiskList.test.tsx (expand; severity accessible name; blast-only file → GitHub link), ReviewFocusList.test.tsx (format and order; click callback) · owner: implementer (happy + failure) / test-writer (rest)
- Verify: `cd client && pnpm typecheck && pnpm exec eslint --no-warn-ignored <new files> && pnpm exec vitest related --run <new files>`

### S11 Compose on Overview
- Covers: R5, R37, R1, R15 · Package / layer: client · L4 `OverviewTab`
- Files: modify client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/{OverviewTab.tsx, styles.ts, OverviewTab.test.tsx}:
  - `PrBriefCard` wraps `LatestVerdict` at the top
  - Intent column: IntentCard + BriefRiskList
  - Blast column unchanged
  - ReviewFocusList below the columns (design 3.webp)
  - New props: `files: PrFile[]`, `onOpenFile(file, line)`
- Skills for implementer: frontend-architecture, react-best-practices, next-best-practices, security
- Depends on: S10
- Done when: IntentCard and BlastCard still read their own hooks; the verdict renders above the summary.
- Tests: extend OverviewTab.test.tsx · owner: implementer
- Verify: `cd client && pnpm typecheck && pnpm exec eslint --no-warn-ignored src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab && pnpm exec vitest related --run src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/OverviewTab.tsx`

### S12 Deep link into Files changed (file + line)
- Covers: R13, R35, R39, R40, SC-1 · Package / layer: client · view `PrDetailView`, L4 `DiffTab`, `SmartDiffGroup`, shared `components/diff-viewer`
- Files:
  - modify PrDetailView/{PrDetailView.tsx, helpers.ts}: `withSearchParams(search, patch)`; `openFile` sets `tab=diff, file, line`; `setTab` clears file/line; pass files + onOpenFile to OverviewTab, focusFile / focusLine to DiffTab
  - DiffTab.tsx: notice "File not in this PR's diff" when focusFile ∉ files; pass the focus down
  - SmartDiffGroup.tsx: open the group that contains the focus file
  - components/diff-viewer/{DiffViewer,FileCard,CodeLine}: `focus` prop → FileCard opens, `id`/data attribute per file and per new-side line, one `useEffect` scrollIntoView with `scroll-margin-top: var(--pr-header-h)`
  - i18n key in the DiffTab `prReview.smartDiff` namespace file (the implementer confirms it is client/messages/en/prReview.json)
- Skills for implementer: frontend-architecture, react-best-practices, next-best-practices, security
- Depends on: S11
- Done when: `?tab=diff&file=a.ts&line=12` opens a.ts and scrolls to line 12; an unknown file shows the notice.
- Tests: extend DiffTab.test.tsx (focus opens the file; unknown file → notice; scrollIntoView mocked called) · owner: implementer; PrDetailView link test · test-writer
- Verify: `cd client && pnpm typecheck && pnpm exec eslint --no-warn-ignored <changed files> && pnpm exec vitest related --run <changed files>`

## Slices
- A (server): S1, S2, S3, S4, S5, S7, S6. Files: server/src/vendor/shared/{contracts/brief.ts,index.ts}, server/src/modules/{brief/**,project-context/{ports,repository,service}.ts,intent/service.ts,index.ts}, server/src/platform/container.ts, server/src/prompts/brief.system.md, server/test/brief*.ts, server/test/project-context-service.test.ts, server/README.md · wave 1
- B (client): S8, S9, S10, S11, S12. Files: client/src/vendor/shared/{contracts/brief.ts,index.ts}, client/src/lib/hooks/{reviews.ts,hooks.test.tsx}, client/src/app/repos/[repoId]/pulls/[number]/_components/{PrBriefCard,BriefRiskList,ReviewFocusList,OverviewTab,PrDetailView,DiffTab,SmartDiffGroup}/**, client/src/components/diff-viewer/**, client/messages/en/{brief,prReview}.json · wave 1
- The file sets do not overlap. Contract parity is guaranteed by the exact shape in `## Contracts`; integration-checker diffs the two copies.

## Execution mode
- Decided: multi (D5). Two implementers run in parallel (slice A server, slice B client) with `Verify: scoped`, then integration-checker.
- Question for the user: — (answered 2026-12-07)

## Integration check
- `diff server/src/vendor/shared/contracts/brief.ts client/src/vendor/shared/contracts/brief.ts` → no output
- `cd server && pnpm typecheck && pnpm lint:arch && pnpm exec vitest run --exclude '**/*.it.test.ts'`
- `cd server && pnpm exec vitest run .it.test` (Docker; check that no `↓ …it.test.ts` was skipped, server/INSIGHTS 2026-11-25)
- `cd client && pnpm typecheck && pnpm lint && pnpm test`
- `cd mcp && npm run typecheck` (only if mcp/node_modules exists; vendor/shared changed)
- Load the PR page once in the browser (client/INSIGHTS 2026-11-20: barrel runtime import bug is invisible to tests)

## Test plan
- server unit `brief-domain.test.ts` → R6–R12, R21, R27, R29, R30, U1, U4, E6–E8, E11–E13 · owner: implementer · no Docker
- server unit `brief-service.test.ts` → R3, R18, R20, R23, R28, E1, E9, E10 · owner: implementer
- server unit `project-context-service.test.ts` (extend) → attached specs input · owner: implementer
- server `brief.it.test.ts` → R2, R16, R19, E3 · owner: implementer (core) + test-writer (extra) · Docker
- client hooks test → R4, R15 · owner: implementer
- client RTL PrBriefCard / BriefRiskList / ReviewFocusList / OverviewTab / DiffTab → R1, R5, R7, R8, R13, R14, R22, R24–R26, R34–R41 · owner: implementer + test-writer
- e2e: none required. UI smoke with one real generation per OQ-1 (user-owned).

## Risks → reviewers
- Prompt-injection surface: PR description, issue text, attached docs and intent text in one prompt; model-named files shown as links → security-review
- Refactor of `ProjectContextService.resolveForRun` into a shared helper may change review-run docs → architecture-reviewer
- New public methods on IntentService / ProjectContextService used cross-module through the container (no module-to-module import) → architecture-reviewer
- In-process single-flight (D1) assumes one API instance (server/AGENTS.md#Gotchas) → architecture-reviewer
- Synchronous POST holds the request for the model latency; timeout bound by `BRIEF_LIMITS.timeoutMs` → architecture-reviewer

## Out of scope
- Prior PRs block, MCP tool, cache invalidation on model change, auto-regeneration, Intent computation in a brief, Agent-run trace for the brief, merging into Intent `risk_areas` (spec#Non-goals).
- Editing specs/M5-2026-12-06-2-project-context.md.
- A new LLM port option to disable transport retries (D2).

## Open questions
- Code details the implementer confirms while working (each is a note, not blocking):
  - `pr_files` column names for path / additions / deletions (S4)
  - `server/src/modules/index.ts` entry format (S6)
  - the DiffTab `prReview.smartDiff` strings live in `client/messages/en/prReview.json` (S12)
  - BlastTree caller links use `githubBlobUrl` (S10 reuses the same helper)
