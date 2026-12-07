# Retro: pr-brief · 2026-12-07
Kind: sdd · Sessions: 113b8c38 (spec-creator, implementation-planner), 69a27c30 (/sdd + demo PR + video) · Metrics: retro-metrics.json
Verdict: reached the goal (self-review APPROVE, spec implemented, pushed to PR #10) at 97.5M Σ — 11% below the onboarding-tour run, but 3 reviewer stages needed a resume to finish reading, and self-review still found 1 CRITICAL + 2 HIGH the reviewers passed.

## Summary
- Wall 8.0h · waiting on user 2.6h · agents 18 (4 parallel groups) · fix rounds 3 (UI smoke U1–U8, verify AC-17 test, self-review SR-1..3)
- Tokens Σ 97.54M: main 51.02M (52%) · agents 46.52M (48%)
- Top 3 findings:
  1. Shallow PASS → resume: arch-1, security-1 and plan-verifier verify-1/verify-2 all returned while listing diff files they had not read; each needed a SendMessage resume (ledger rows "PASS (shallow) → resumed", "PASS (Not reviewed list) → resumed", verify FAIL "PARTIAL: unread items").
  2. Self-review found what the dedicated reviewers passed: SR-2 (grounding against facts not sent) and SR-3 (regex on the unclipped PR body) were both traced by security-reviewer, which called SR-3 "not a new problem (ReDoS excluded anyway)" (reports/security-2.md) — its prompt excludes regex DoS, while server/INSIGHTS 2026-11-28 records it as a real event-loop block here.
  3. UI smoke found 8 design gaps (U1–U8) after 364 green client tests: the plan placed Risk areas as a separate card and never stated nesting / label placement from designs/1–5 (reports/ui-smoke.md, plan S11).

## Agent timeline
| # | Agent | Model | Start | Wall / active | Σ tokens (peak ctx) | Cache hit | Resumes | Guard / err | Outcome |
|---|---|---|---|---|---|---|---|---|---|
| 1 | spec-creator | opus | 02:11 | 8.0m / 3.7m | 934k (85k) | 83% | 1 | 0 / 0 | DRAFTED |
| 2 | implementation-planner | opus | 02:24 | 5.1h / — | 1.97M | 79% | 2 | 0 / 1 | READY |
| 3 | implementer A (server) | opus | 07:31 | 7.7m | 8.64M (212k) | 98% | 0 | 4 / 5 | DONE |
| 4 | implementer B (client) | opus | 07:31 | 9.4m | 13.39M (231k) | 98% | 0 | 6 / 7 | DONE |
| 5 | integration-checker | haiku | 07:41 | 3.0m / 4.4m | 1.01M (78k) | 92% | 1 | 3 / 16 | NEEDS_INPUT → PASS |
| 6 | architecture-reviewer | sonnet | 07:44 | 1.5m / 2.2m | 701k (79k) | 89% | 1 | 5 / 7 | PASS (shallow) → PASS |
| 7 | security-reviewer | sonnet | 07:44 | 1.5m / 2.2m | 404k (67k) | 84% | 1 | 1 / 2 | PASS → PASS |
| 8 | test-writer | sonnet | 07:46 | 5.5m | 6.23M (182k) | 97% | 0 | 8 / 9 | DONE |
| 9 | implementer (fix-1, U1–U8) | opus | 07:57 | 5.3m | 5.25M (148k) | 97% | 0 | 7 / 7 | DONE |
| 10 | architecture-reviewer (recheck) | sonnet | 08:02 | 22s | 141k | 71% | 0 | 0 / 0 | PASS |
| 11 | plan-verifier | sonnet | 08:03 | 4.4m / 4.5m | 805k (84k) | 90% | 2 | 3 / 5 | FAIL → FAIL → PASS |
| 12 | test-writer (AC-17, providers) | sonnet | 08:06 | 1.2m | 964k | 92% | 0 | 4 / 4 | DONE |
| 13 | doc-writer | sonnet | 08:08 | 1.3m | 810k | 88% | 0 | 0 / 1 | DONE |
| 14–16 | self-review UI / backend / security | sonnet | 08:10 | ≤1.2m | 1.90M total | 80–86% | 0 | 0 / 0 | 1 CRIT · 2 HIGH · 1 MED |
| 17 | implementer (fix-3, SR-1..3) | opus | 08:12 | 3.4m | 3.05M (107k) | 97% | 0 | 6 / 6 | DONE |
| 18 | architecture-reviewer (recheck) | sonnet | 08:16 | 40s | 334k | 87% | 0 | 2 / 3 | PASS |

```mermaid
gantt
  dateFormat HH:mm:ss
  axisFormat %H:%M
  section main
  spec + plan rounds :02:11:00, 07:25:00
  preflight :07:26:00, 07:31:00
  UI smoke + real generation :07:52:00, 07:57:00
  self-review gate :08:09:00, 08:21:00
  section agents
  implementer A+B :07:31:54, 07:41:20
  integration-checker :07:41:23, 07:44:30
  arch + security :07:44:34, 07:46:10
  test-writer :07:46:14, 07:51:45
  fix-1 U1-U8 :07:57:03, 08:02:20
  plan-verifier :08:03:28, 08:08:00
  doc-writer :08:08:01, 08:09:20
  self-review groups :08:10:39, 08:11:50
  fix-3 SR-1..3 :08:12:27, 08:15:50
```

## Per agent
### implementer B — client (abbaa70d)
- Went easily: DONE first try, contract copied byte-identical from slice A, 83 tests green.
- Difficulties: implementer-guard ×6 — `cd` into `[repoId]` paths ×1 (×3 across implementers), `python3 -c` bodies with `\n` ×4, `open` ×1 (excerpt). Already in ./INSIGHTS 2026-11-28; the agent still tried first.
- Missed: U1–U8 (layout vs designs) → found by UI smoke.

### test-writer (a2a00d44)
- Went easily: DONE, can-fail proof for every new test.
- Difficulties: test-writer-guard ×8 — `grep` ×2, `cut` ×1, `\`/`$` ×4, `cd` ×1.
- Missed: AC-17 — its AC table marked "AC-1/4/17/25/41 … (implementer's) ✓ green", but no test covered refresh → plan-verifier verify-2 PARTIAL, fix round 2.

### integration-checker (a386591f)
- Difficulties: first run NEEDS_INPUT — auto-mode classifier unavailable ×12 (outage, not the agent); `pnpm typecheck --silent` blocked ×2 by readonly-bash-guard (the guard strips `--silent` for npm but not pnpm).

### architecture-reviewer (a35ad56d) / security-reviewer (af0a0637)
- Difficulties: first PASS read ~1/30 client files (arch) / skipped PrDetailView, focus.ts, failureReason (security); both resumed. arch: `git grep --untracked` blocked ×2.
- Missed: SR-2, SR-3 (security traced both paths and cleared them).

### plan-verifier (a2800bea)
- Difficulties: 2 resumes. verify-1 FAIL was "could not confirm" items it had not read (S2 test, S12 scroll margin) plus deviations the ledger did not yet record; not code gaps.

## Duplication
| What | Who | Cost | Fix |
|---|---|---|---|
| `brief/service.ts` read by 7 agents, `plan.md` (33k chars) by 4, spec (22k) by 3 | reviewers, verifier, doc-writer | inherent to the pipeline | none — each needs its own read |
| Main read 3 INSIGHTS files at once (50k chars persisted output) + 20k INSIGHTS by spec-creator | main, spec-creator | ~70k chars per session | acceptable (session protocol) |
| Reviewer resumes re-loading their context | arch, security, plan-verifier ×2 | ~4 extra turns | P5 |

## Waste
| Source | Tokens Σ / time | Evidence |
|---|---|---|
| integration-checker run 1 (classifier outage) | part of 1.01M, ~1.5m | reports/integration-1.md |
| Shallow-PASS resumes (arch, security, plan-verifier ×2) | ~+50% of 1.9M across those agents | ledger rows, reports arch-1/security-1/verify-1/verify-2 |
| fix-3 + recheck + 2nd self-review for SR-1..3 | 3.05M + 334k + checks | reports/self-review-1.md |
| Guard-blocked retries | 49 blocks | metrics Signals |
| Main session after /sdd (demo PR, video, retro) counted in main Σ | part of 51M; context rebuilds at 10:02 (312k, 334k) | metrics Signals |

## Missed
| ID | Found by | Should have been caught by | Why missed |
|---|---|---|---|
| U1–U8 | UI smoke (main) | implementation-planner / implementer B | plan S11 described columns, not the nesting / label placement / alignment shown in designs 1–5 |
| SR-1 (CRITICAL, OverviewTab 8 props) | self-review UI | implementer B (react-best-practices loaded) | not in arch-reviewer scope; implementer did not count props |
| SR-2 (HIGH, grounding vs facts not sent) | self-review backend | security-reviewer, implementer A | server/INSIGHTS 2026-11-25 rule not in the security-reviewer checklist |
| SR-3 (HIGH, regex before clip) | self-review backend | security-reviewer | prompt excludes "regex DoS" unless concretely exploitable |
| AC-17 test | plan-verifier verify-2 | test-writer | AC row credited an existing test without reading its assertions |

## Trend
vs median of 1 earlier `sdd` run (onboarding-tour): wall 8.0h (+17%), agents 18 (−38%), Σ 97.54M (−11%), agent Σ 46.52M (−23%), guard blocks 49 (−72%), errors 76 (−61%), fix rounds 3 (−50%). The onboarding-tour proposals P1–P4 (commit 0df4fcb) moved guard blocks and fix rounds the right way. Its lesson "self-review found HIGHs the dedicated reviewer passed" repeated (SR-2/SR-3) — not fixed at the source yet → P1.

## Proposals
| P | Target file | Change | Metric it should move | Evidence | Decision |
|---|---|---|---|---|---|
| P1 | `.claude/agents/security-reviewer.md` | In the exclusion list, add after "regex DoS": "(except a regex run on untrusted PR / issue / spec / LLM text before it is clipped — server/INSIGHTS 2026-11-28 recorded a real ~30 s event-loop block)"; add to the checklist: "LLM-cited paths / lines are grounded only against the facts actually sent to the model (server/INSIGHTS 2026-11-25)". | self-review security/backend HIGH found after a security PASS: 2 → 0 | security-2.md "ReDoS excluded anyway"; SR-2, SR-3 | applied 2026-12-07 |
| P2 | `.claude/agents/test-writer.md` | Rule: "An AC row may cite an existing test only after you Read the assertion that proves that AC; quote the test name and the asserting line. Otherwise write the test." | plan-verifier PARTIAL for missing tests: 1 → 0 | tests-1.md AC-17 row; verify-2.md | applied 2026-12-07 |
| P3 | `.claude/agents/hooks/readonly-bash-guard.mjs` | Strip `--silent` / `-s` from pnpm script args the same way `checkNpm` does (+ a test case in its `*.test.mjs`). | readonly guard blocks on `pnpm typecheck --silent`: 2 → 0 | integration-checker excerpt | applied 2026-12-07 |
| P4 | `.claude/agents/implementation-planner.md` | When the spec lists designs: every UI step states, per frame, which container holds each new element, label inside / outside the card, alignment of meta lines, and the focused / highlighted state; smoke compares against these lines. | UI smoke U items: 8 → ≤2 | ui-smoke.md U1–U8, plan S11 | applied 2026-12-07 |
| P5 | `.claude/skills/sdd/SKILL.md` | Stage 2 / 5: "Any reviewer or plan-verifier report whose `Not reviewed` / `Not verifiable` lists files of this diff (not the user-owned smoke) is incomplete: resume the SAME agent with those files named before saving it as the stage result." | resumes after a stage was saved: 4 → 0 | ledger rows arch/security/verify | applied 2026-12-07 |
| P6 | `.claude/skills/sdd/SKILL.md` | Run each /sdd stage group in a fresh chat resumed from `state.md` (implement · review+tests · smoke+verify · docs+gate), not one long session. | main Σ share 52% → ≤30% | main context rebuilds 312k/334k, main 51.02M | applied 2026-12-07 |
| P7 | `.claude/skills/sdd/SKILL.md` | UI smoke runs in a subagent that writes `ui-smoke.md`; the main session reads only its U list (screenshots stay out of the main context). | main Σ during smoke | smoke screenshots in main | applied 2026-12-07 |
| P8 | `.claude/skills/sdd/SKILL.md` | After the gate, end the /sdd session; follow-up work (demo PR, video, retro) starts a new chat. | main Σ after gate | demo PR + video + retro counted in main Σ | applied 2026-12-07 |

## Insight candidates
- Self-review again caught HIGHs the security-reviewer cleared (2nd run in a row); cause: the reviewer prompt's generic exclusions overrode repo INSIGHTS rules → P1 applied; recorded in ./INSIGHTS.md.
