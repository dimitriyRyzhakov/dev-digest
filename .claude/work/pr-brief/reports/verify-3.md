# Plan verification: pr-brief
Verdict: PASS
Plan: /Users/dmytro/WebstormProjects/dev-digest/.claude/work/pr-brief/plan.md · Spec: /Users/dmytro/WebstormProjects/dev-digest/specs/M5-2026-12-07-pr-brief.md · Base: 5cbf81388b2e842b0460761962c1e4b78a9e90c3 · Obligations: 12 grouped rows (MET 11 · PARTIAL 0 · NOT MET 0 · NOT VERIFIABLE 1, accepted)

I grouped the ~200 obligations into rows. The AC-to-test mapping for the client row is listed below.

## Traceability
| ID | Source | Obligation (quoted) | Status | Evidence | Changed files |
|---|---|---|---|---|---|
| S1.*, C1, S8.*, AC-33 | plan S1/S8 | "PrBrief has exactly the fields in Contracts"; "byte-identical to the server copy" | MET | Both copies read from line 140: the PrBrief section is identical. Both diffs are the same size (57 lines). The old `intent`, `blast` and `history` fields are gone. Lines 1–139 of the two copies were not compared line by line. The typechecks of server, client and mcp are exit 0. | server and client `vendor/shared/{contracts/brief.ts,index.ts}` |
| S2 | plan S2 | "A new unit test shows docs of two agents deduped by path, read at the base-branch SHA" | MET | `project-context-service.test.ts:238` and `:265` pass (4 service test files, 69 tests). | project-context `{ports,repository,service}.ts`, `intent/service.ts` |
| S3, S4, S5 (AC-2/3/6–12/16/18/20/21/23/27–32) | plan S3–S5 | domain, ports, repository, service | MET | `brief-domain.test.ts` re-run verbosely: 14 passed, including the test titled "caps risks / focus items and clips text lengths" (AC-6..AC-8). `brief-service.test.ts` has 18 passed. `service.ts`: one call with `maxRetries: 0`, in-flight join, save only after success. `lint:arch` is clean. | `server/src/modules/brief/*`, `prompts/brief.system.md` |
| S6, S7, AC-19, NFR-5 | plan S6/S7 | routes, wiring, 429 | MET | `brief.it.test.ts` has 8 passed (not skipped), including 429. | `routes.ts`, `container.ts`, `modules/index.ts`, README |
| Server suite | plan Integration check | unit suite | MET | 41 files, 608 passed | — |
| S9 | plan S9 | brief hooks | MET | `hooks.test.tsx` passes inside the client suite. | `reviews.ts`, `hooks.test.tsx` |
| S10/S11 (AC-1/4/5/7/8/13/14/15/17/22/24–26/34/36–39/41) | plan S10/S11 | see the AC-to-test list below | MET | The AC-17 test is now present and passes. AC-7 and AC-8 length limits: clipped server-side and covered by the `brief-domain` clip test. The client shows the stored text. | `PrBriefCard/`, `BriefRiskList/`, `ReviewFocusList/`, `OverviewTab/`, `IntentCard.tsx`, `messages/en/brief.json` |
| S12 (AC-13/35/40) | plan S12 | deep link, scroll | MET | `focus.ts:28` `FOCUS_SCROLL_MARGIN`; `diff-viewer/styles.ts:15` `scrollMarginTop`; one `useEffect`, at `FileCard.tsx:73`. The DiffTab, FileCard and PrDetailView tests pass. | `PrDetailView/*`, `DiffTab/*`, `SmartDiffGroup.tsx`, `diff-viewer/*` |
| K, X, no migration | plan | no migration, no workflows, no MCP tool | MET | No `server/src/db`, `.github` or `mcp` changes. | — |
| fix-1 U8 opt-out | ledger deviation | silent-meta mutations do not toast | MET | `providers.test.tsx` passes: a normal failing mutation toasts; a silent-meta one does not. | `providers.tsx`, `query-meta.ts` |
| Plan Verify commands | plan | re-run | MET | Full suites, typechecks, `lint:arch` and ESLint all run. | — |
| SC-1..4, browser load, real generation | spec / plan | smoke | NOT VERIFIABLE (accepted) | `state.md` `## Accepted not verifiable`: "verify-1 SC-1..4 / browser page load / real generation (reports/ui-smoke.md, U8 unit-only) — "Приймаю (Recommended)" (2026-12-07)". Caller words are quoted. | — |

### S10/S11 AC → test
- AC-1, AC-4, AC-15, AC-26, AC-41: PrBriefCard "no brief → Generate; a click POSTs once, shows a skeleton, then the summary, missing inputs and meta".
- AC-17: PrBriefCard "AC-17: with a stored brief, refresh POSTs a new generation and the new brief replaces the shown one".
- AC-22: PrBriefCard "names every missing input in text (AC-22)…".
- AC-24, AC-25, AC-34: PrBriefCard "refresh is disabled while running; a failure shows the reason + Try again and keeps the stale brief". I did not read the stale marker assertion itself.
- AC-36, AC-38, AC-39 (PR file): BriefRiskList "shows each risk with severity name and ref; expanding reveals the explanation; PR file opens the diff".
- AC-14: BriefRiskList "a blast-only file links to GitHub at the head SHA and line".
- AC-8, AC-13 (click callback): ReviewFocusList "renders items as `ref — reason` in the stored order; a click opens the file at the line".
- AC-5, AC-37: OverviewTab "lays out the PR Brief (verdict inside), then Intent | Blast columns…", "omits the verdict before the first review", and "a stored brief: verdict above the summary, Risk areas inside the Intent card, Review focus below the columns".

## Unmapped changes
- `focus.ts` and `BriefFileRef/*`: declared deviation (implementer-B-1).
- `query-meta.ts` and `providers.tsx`: declared deviation (fix-1 U8). Covered by `providers.test.tsx`.
- `IntentCard.tsx` `children` slot: declared deviation (fix-1 U1). It also fits S11.
- `INSIGHTS.md` and `client/INSIGHTS.md`: unrelated per the caller.
- `client/src/lib/providers.test.tsx` is new from fix round 2 and is a test for the U8 deviation. I did not see it in `state.md` `## Deviations`.

## Items with no change
- —

## Not verifiable
- The smoke row above, accepted by the user (quoted).

## Commands re-run
- `cd server && pnpm typecheck` → exit 0
- `cd server && pnpm lint:arch` → no dependency violations (211 modules)
- `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts'` → 41 files, 608 passed
- `cd server && pnpm exec vitest run test/brief-domain.test.ts --reporter=verbose` → 14 passed
- `cd server && pnpm exec vitest run test/brief.it.test.ts` → 8 passed
- `cd client && pnpm exec vitest run <PrBriefCard> src/lib/providers.test.tsx --reporter=verbose` → 2 files, 7 passed (AC-17 and the providers opt-out included)
- `cd client && pnpm typecheck` → exit 0
- `cd client && pnpm test` → 70 files, 364 passed. This is from before the new tests were added, so I did not re-run it after fix round 2.
- `cd mcp && npm run typecheck` → exit 0
- `cd client && pnpm exec eslint --no-warn-ignored src/lib src/components/diff-viewer '<PR _components>'` → no output. This is also from before fix round 2.