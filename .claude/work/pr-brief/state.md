# Ledger: pr-brief
Spec: specs/M5-2026-12-07-pr-brief.md · Plan: .claude/work/pr-brief/plan.md · Mode: multi
Branch: feat/onboarding-tour · Base: 5cbf81388b2e842b0460761962c1e4b78a9e90c3

## Stages
| Stage | Status | Date | Report |
|---|---|---|---|
| preflight | DONE | 2026-12-07 | — |
| implementer A (server) | DONE | 2026-12-07 | reports/implementer-A-1.md |
| implementer B (client) | DONE | 2026-12-07 | reports/implementer-B-1.md |
| integration | NEEDS_INPUT (Bash classifier outage, nothing ran) | 2026-12-07 | reports/integration-1.md |
| integration | PASS | 2026-12-07 | reports/integration-2.md |
| arch-review | PASS (shallow) → resumed | 2026-12-07 | reports/arch-1.md |
| arch-review | PASS | 2026-12-07 | reports/arch-2.md |
| security | PASS (Not reviewed list) → resumed | 2026-12-07 | reports/security-1.md |
| security | PASS | 2026-12-07 | reports/security-2.md |
| tests | DONE (no B<n>) | 2026-12-07 | reports/tests-1.md |
| smoke | U1–U8 (user: fix all) | 2026-12-07 | reports/ui-smoke.md |
| arch recheck (fix-1) | PASS | 2026-12-07 | reports/arch-3.md |
| smoke re-check | PASS (U8 unit-only) | 2026-12-07 | reports/ui-smoke.md |
| verify | FAIL (PARTIAL: unread items; unmapped = recorded deviations; NOT VERIFIABLE: smoke) | 2026-12-07 | reports/verify-1.md |
| verify | FAIL (PARTIAL: AC-17 client test missing; smoke now accepted) | 2026-12-07 | reports/verify-2.md |
| tests (fix round 2) | DONE | 2026-12-07 | reports/tests-2.md |
| verify | PASS → spec Status: implemented | 2026-12-07 | reports/verify-3.md |
| docs | DONE | 2026-12-07 | reports/docs-1.md |
| gate (self-review, base origin/feat/onboarding-tour — user: stacked PR) | BLOCK (SR-1 CRITICAL; SR-2/3 HIGH, user: fix all) | 2026-12-07 | reports/self-review-1.md |
| arch recheck (fix-3) | PASS | 2026-12-07 | reports/arch-4.md |
| gate (self-review) | APPROVE (1 MEDIUM, 1 pre-existing HIGH) | 2026-12-07 | .claude/self-review/summary.md |

## Fix rounds
- 1: Fix reports/ui-smoke.md · U1–U8 → reports/fix-1.md (DONE)
- 2: Fix reports/verify-2.md · AC-17 test gap (+ Providers silent-toast test from fix-1 handoff) → reports/tests-2.md (DONE)
- 3: Fix reports/self-review-1.md · SR-1, SR-2, SR-3 → reports/fix-3.md (DONE)

## Accepted not verifiable
- verify-1 SC-1..4 / browser page load / real generation (reports/ui-smoke.md, U8 unit-only) — "Приймаю (Recommended)" (2026-12-07)

## Notes
- Smoke: user approved setting Settings feature_models.risk_brief = openrouter / deepseek/deepseek-v4-flash (default openai had no key).

## Deviations (recorded by main session from reports)
- BriefFileRef/* and components/diff-viewer/focus.ts — implementer-B-1 ## Deviations (shared file-ref for AC-13/14/39; shared DiffFocus type for S12).
- client/src/lib/query-meta.ts + providers.tsx MutationCache opt-out — fix-1 U8 (user chose to fix the double error, 2026-12-07); arch-3 PASS.
- client/src/lib/providers.test.tsx — tests-2, covers the U8 opt-out.
- IntentCard `children` slot — fix-1 U1 (user chose to fix the design gap).
