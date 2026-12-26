# Fan-out ledger

One row per fan-out: features built in parallel worktrees and merged into one checked branch.
Measured values, no estimate of a sequential run; human review time may be self-reported. A value nobody measured says "not measured".

| Date | Features (A / B) | Cost A + B | Start → green merge | Overlap of active work | Human review | Shared files / conflicts | Fix rounds A / B | Check runs until green | Result |
|---|---|---|---|---|---|---|---|---|---|
| 2026-12-26 | Multi-Agent Review (M7) / Export to CI (M6) | $26.37 + $31.37 = **$57.74** (45.0M + 43.8M tokens) | 08:43 → 11:12 CET = **2 h 29 min** | **53 min** (active: A 62, B 62) | ≈40 min, self-reported; answers to agent questions: A 2.1, B 6.5 min | 7 / **6** (0 for A, 6 for B) | 0 / 2 | 7 runs, 2 of them repeats | [PR 16](https://github.com/dimitriyRyzhakov/dev-digest/pull/16), [summary](2026-12-26-l07-summary.md) |

## How the values are measured

- **Cost**: token usage in the Claude Code transcripts of the two worktree sessions, subagents
  included, times the public API prices of 2026-12-26 (Opus 5.6, Sonnet 5.6; cache writes by their
  5 min / 1 h type). It is an API equivalent, not a subscription bill. The merge session and earlier
  abandoned attempts are not included.
- **Start → green merge**: first record of the earlier session → end of the last green check on the
  merged branch.
- **Overlap**: time when both sessions wrote transcript records; a pause over 2 minutes ends an
  active period.
- **Human review**: time a person spent reading the diff. The transcripts cannot show it, so it has
  to be noted by hand; "self-reported" marks an estimate from memory.
- **Conflicts**: files git could not merge. Shared files: changed on both branches.

## Notes

### 2026-12-26

- Conflicts: `schema/runs.ts`, `nav.ts`, migration journal and `0022` snapshot, two `INSIGHTS.md`.
  Both branches had generated migration `0022`; the one of B was regenerated as `0023_ci_export`
  with the same statements.
- Check runs: A 1, B before the merge 1, B on the new base 1 + a repeat of the server unit tests (a
  50 ms CPU-budget test failed under parallel load), merged branch 1 + a repeat (wrong Vitest flags
  in the check script), browser e2e 1. No run found a product bug.
- Merged branch: server 702 unit, 122 integration, 46 `verify:l06`; client 409; reviewer-core 50;
  agent-runner 43; mcp 231; browser flows 9 of 9. The harness evals had nothing to run: neither
  branch touches `.claude/`, `CLAUDE.md` or `evals/`.
- Open: a test PR reviewed in GitHub Actions, a CRITICAL finding blocking the merge through a
  required check, and that run shown in CI Runs.
