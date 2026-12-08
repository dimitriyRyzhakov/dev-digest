---
name: sdd
description: Runs the DevDigest Spec-Driven Development delivery pipeline for an approved plan (implementer → architecture + security review → fix loop → tests → fix loop → UI smoke → plan-verifier → docs → self-review), keeping state in the feature ledger. User-invoked only.
disable-model-invocation: true
argument-hint: <slug | plan path> [notes…] [designs: <paths>] [--from <stage>] [--rounds N]
---

# /sdd — Spec-Driven Delivery

Runs every stage after an **approved plan**, from the first implementer to a PR-ready branch.
Not part of it (run them by hand first, see root `AGENTS.md#Read when…`): `spec-creator`,
`implementation-planner`. Never commits, pushes or opens a PR.

Agent catalog, permissions, ledger template: `.claude/agents/README.md` — read a section only when a
step below names it.

## Inputs (`$ARGUMENTS`)

- `<slug>` or `.claude/work/<slug>/plan.md` (required). A spec path or nothing → stop:
  "no plan — run implementation-planner on the approved spec first".
- Free text (extra requirements, prompts, constraints) → write it once to
  `.claude/work/<slug>/notes.md` (append with a date if it exists). Never repeat it in agent prompts —
  pass the path.
- `designs: <paths>` (PNG / screenshots) → copy into `.claude/work/<slug>/designs/`. No Figma tools:
  a Figma link → ask the user to export the frames as PNG.
- `--from <stage>`: `implement | review | tests | smoke | verify | docs | gate`. `--rounds N`: fix
  rounds per stage before asking (default 2).

## Token rules

- Prompts carry **paths**, never pasted plan / spec / diff / report text. Agents read files themselves.
- The main session does not read source or diffs. From a report it reads only `Status:` and the
  blocking IDs; it saves the report once and never echoes it in chat (one status line per stage).
- One implementer call per fix round, with every blocking ID of every open report.
- Re-run only the reviewer whose IDs were fixed; architecture-reviewer re-runs in `Recheck:` mode.
- Resume from the ledger; never redo a stage marked DONE.
- Main-session Bash never `cd`s: use `(cd client && …)` subshells or absolute paths — a plain `cd` moves
  the session cwd, and the next agent starts in that package (test-writer came back PARTIAL).
- **Fresh chat per stage group** (main context is re-read every turn; pr-brief main = 52% of Σ):
  1) preflight + implement · 2) review + tests · 3) smoke + verify · 4) docs + gate. At the end of a
  group: ledger updated, one line to the user "next: `/sdd <slug>` in a new chat", stop. The new chat
  resumes from `state.md` (first stage not DONE). Stay in the same chat only while a fix loop is open.
- **After the gate the /sdd session ends.** Commit / PR may happen there; anything else (demo PR,
  video, retro, follow-up features) starts in a new chat.

## Stage 0 — Preflight

1. Read `./INSIGHTS.md` + `<pkg>/INSIGHTS.md` of every package the plan touches.
2. Plan `Status: READY` (else stop and show its status). The spec its `Spec:` names has
   `Status: approved` (else stop). `Mode: ASK_USER (recommend: …)` → AskUserQuestion "single agent or
   multi-agent?" (recommended first), write `Mode: single | multi` into plan.md.
3. `.claude/work/<slug>/state.md` exists → read it, resume at `--from` or the first stage not DONE.
   Otherwise: on `main` → `git switch -c feat/<slug>`; create the ledger (template:
   `.claude/agents/README.md#Feature ledger`) with `Base: <git rev-parse HEAD>`.

Ledger after EVERY stage: report saved verbatim to `.claude/work/<slug>/reports/<stage>-<n>.md`,
row added to `## Stages`, fix rounds to `## Fix rounds`.

## Prompt templates

`W` = `.claude/work/<slug>`. Add `Notes: W/notes.md` / `Designs: W/designs/` only when they exist.

| Agent | Prompt |
|---|---|
| implementer | `Plan: W/plan.md · Ledger: W/state.md` (+ `Slice: <name> · Verify: scoped` in multi) |
| implementer (fix) | `Plan: W/plan.md` + one line per report: `Fix: W/reports/<r>.md · <IDs>` |
| integration-checker | `Base: <sha> · Files: <slice → files from each ## Files>` |
| architecture-reviewer | `Slug: <slug> · Base: <sha> · Plan: W/plan.md` |
| security-reviewer | `Slug: <slug> · Base: <sha>` |
| security-reviewer (recheck) | `Base: <sha> · Recheck: W/reports/security-<n>.md · <IDs> · Files: <fix report ## Files>` |
| architecture-reviewer (recheck) | `Base: <sha> · Recheck: W/reports/arch-<n>.md · <IDs> · Files: <fix report ## Files>` |
| test-writer | `Plan: W/plan.md · Base: <sha> · Reports: W/reports/implementer-1.md, <last fix report>` |
| plan-verifier | `Plan: W/plan.md · Base: <sha> · Ledger: W/state.md` |
| doc-writer | `Plan: W/plan.md · Spec: <path> · Reports: W/reports/ · Package(s): <pkgs> · Reader: developer` |

## Stages

1. **implement** — `Mode: single`: one implementer. `Mode: multi`: one implementer per slice in
   parallel (one message), then integration-checker; each failure → SendMessage to the owning slice
   (counts as a fix round). Slice `## Insights` candidates → append yourself once at the end.
   `BLOCKED` / `PARTIAL` → stop, show the reason.
2. **review** — in one message, both in the background: architecture-reviewer and
   security-reviewer (Sonnet subagents — the diff never enters the main context). Save
   `arch-<n>.md` / `security-<n>.md`. `Agent type 'security-reviewer' not found` (new session
   needed) → fall back to the built-in `/security-review` (Skill), number its findings `SEC-1…`. Blocking: arch BLOCKER / MAJOR with `in_diff: true`, SEC
   CRITICAL / HIGH → **fix loop**. security `PARTIAL` (files under `## Not reviewed`) → resume the SAME
   agent with those files named; also check its `## Dropped` candidates against the real dependency.
   Same for ANY reviewer status (PASS included): `## Not reviewed` lists files of this diff → the
   report is incomplete; resume the SAME agent with those files named before saving it as the stage
   result (pr-brief: arch-1 and security-1 both passed after reading a fraction of the diff).
   After arch PASS with MINOR findings left → AskUserQuestion "Fix MINOR <IDs>?" (Yes / Skip);
   Yes → one fix round + recheck, it does not count toward `--rounds`. NIT never.
3. **tests** — test-writer (after the review fixes, so tests target the final structure).
   `B<n>` → fix loop; then recheck arch on the fix's files (it touched source).
   `NEEDS_ANSWERS` → ask the user, resume the same agent (SendMessage).
4. **smoke** — only if `git diff --name-only <Base>` has `client/` files. Runs in a `general-purpose`
   subagent (Sonnet) so screenshots never enter the main context: the main session first asks the user
   about the real generation (below) and the dev stack, then passes `Slug · Designs: W/designs/ ·
   Pages: <urls> · Real generation: yes|no` and reads back only the `U<n>` list. No browser tools in the
   subagent → the main session does it itself, with `read_page` / zoomed screenshots at scale ≤0.5.
   The walk: open each changed page in the built-in browser on the running stack (or run the matching
   `e2e/specs/*.flow.json`), write `W/reports/ui-smoke.md`. Compare at the design frame's viewport against `W/designs/*` element by
   element — layout, sizes, colours, borders, fonts, and what the design does NOT show — and list every
   difference as `U<n>` (presence of the elements is not enough). LLM-backed page → ask the user, then
   run ONE real generation (fixtures hide what the model really returns). `U<n>` → AskUserQuestion
   which to fix → fix loop → smoke again.
5. **verify** — plan-verifier. Before the fix loop, record every implementer `## Deviations` and
   user-chosen fix under `## Deviations` in the ledger. PARTIAL / NOT VERIFIABLE because the verifier
   did not read a file (not a code gap) → resume the SAME agent with the files / lines named, not a
   fix round. NOT MET / real PARTIAL → fix loop → plan-verifier again.
   NOT VERIFIABLE → AskUserQuestion per batch (accept / fix), record the user's quote under
   `## Accepted not verifiable`. PASS → set the spec's `Status: implemented`.
6. **docs** — doc-writer.
7. **gate** — `self-review` skill. BLOCK → save CRITICALs as `W/reports/self-review-<n>.md`
   numbered `SR-1…` → fix loop → self-review again. APPROVE → final summary (stages, rounds,
   accepted items, MINOR left) and ask: commit + PR / stop. Write end-of-task INSIGHTS BEFORE the
   gate run (an edit after it makes the report stale and forces another run). Then the session ends
   (see Token rules); `/workflow-retro` runs in a new chat.

## Fix loop

```
round r (≤ --rounds per stage):
  implementer  Fix: <every report with open blocking IDs> · <IDs>   → reports/fix-<k>.md
  integration-checker  only if Mode: multi or the fix touched >1 package
  re-run only what the fixed IDs came from:
    A<n>  → architecture-reviewer Recheck (IDs + fix ## Files)        → reports/arch-<n+1>.md
    SEC   → security-reviewer Recheck, only if the fix touched a file it flagged → reports/security-<n+1>.md
    B<n>  → repro tests are in the fix report (✓ / ✗), arch Recheck on the fix's files
    PV    → plan-verifier                                            → reports/verify-<n+1>.md
    SR    → self-review
  an ID still open or a new blocking ID → next round
```

Fix report marks an ID ✗ "needs a decision" → do not retry it; ask the user. Rounds exhausted →
AskUserQuestion: one more round / accept the rest (record in ledger) / stop.

## Stop and ask

Any agent `BLOCKED` or `NEEDS_ANSWERS`, rounds exhausted, NOT VERIFIABLE items, a needed change to
the spec or plan (never edit them yourself beyond `Mode:` and `Status: implemented`), and the final
commit / PR decision. Everything else runs without asking.
