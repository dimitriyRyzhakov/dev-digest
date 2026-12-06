# DevDigest

Local-first AI PR review. Starter: import PR → run agent review → grounded findings.
Roadmap milestones M1–M8: README.md#roadmap.

## Stack
Node ≥22 · pnpm ≥10 · TypeScript 5.x · Zod 3 · Postgres 16 + pgvector (Docker only)

## Packages (NO workspace — each has own package.json + lockfile)
| Dir | Role | Port |
|---|---|---|
| server/ | Fastify API + Drizzle + repo-intel indexer | 3001 |
| client/ | Next.js studio | 3000 |
| reviewer-core/ | pure review engine, no I/O | — |
| e2e/ | agent-browser flows | — |
| mcp/ | `devdigest-mcp` stdio MCP server, thin client of the API (npm) | — |

Cross-package code via tsconfig path aliases, not published modules.
Each package has its own AGENTS.md — package conventions live there, not here.
Working in `<package>/` → read `<package>/AGENTS.md` first (not every agent loads nested files on its own).

## Commands
- Full stack from zero: `./scripts/dev.sh` (flags: --no-seed --no-client --db-only --mcp)
- MCP server deps for `.mcp.json` (`devdigest`): `./scripts/dev.sh --mcp` (npm ci in mcp/ once)
- Reset DB: `docker compose down -v`, then `./scripts/dev.sh`
- Per-package commands: that package's AGENTS.md

## Per-package doc layout
- `README.md` — what the package is + diagrams
- `docs/` — how it works (durable deep-dives)
- `specs/` — feature specs for milestones (exception: `e2e/specs/` = test flows).
  A feature spanning several modules → ONE spec in the root `specs/` (see `specs/README.md`)
- `INSIGHTS.md` — lessons learned (7 fixed sections); append via the `engineering-insights` skill.
  Cross-cutting lessons → root `./INSIGHTS.md`

## Read when…
- Starting a milestone feature → README.md#roadmap, then `specs/` (cross-module) and `<package>/specs/`
- Touching tests or CI → TESTING.md
- Writing/editing a reviewer agent prompt → docs/agent-prompts/README.md
- Feature / multi-file change → an approved spec first (`specs/` or `<pkg>/specs/{M<n>|X}-*.md`, format:
  `spec-format` skill; the planner never drafts one). Figma designs → export the frames as PNG to
  `.claude/work/<slug>/designs/` first (the agent has no Figma tools). No approved spec →
  `spec-creator` agent (`.claude/agents/spec-creator.md`): it returns
  `Status: NEEDS_ANSWERS` with questions / proposals → ask the user them (AskUserQuestion), resume the SAME
  agent with the answers (SendMessage), repeat until `DRAFTED` → show the draft; on the user's explicit yes
  set `Status: approved` yourself (the agent never can) → `implementation-planner` agent (read-only, `.claude/agents/implementation-planner.md`)
  with the spec path → save its plan to `.claude/work/<slug>/plan.md` (spec-creator and the planner are
  run by hand, never by `/sdd`)
- Approved plan → `/sdd <slug> [notes] [designs: …]`: implementer → architecture-reviewer ∥
  security-reviewer → fix loop → test-writer → fix loop → UI smoke → plan-verifier → doc-writer →
  self-review, with the ledger `.claude/work/<slug>/state.md`. Stages, prompts, fix loop and stop rules:
  `.claude/skills/sdd/SKILL.md` (any agent can follow it by hand); catalog / permissions:
  `.claude/agents/README.md`. A new chat on a feature starts by reading its `state.md`
- Plan `Status: NEEDS_ANSWERS` → ask the user its `## Clarifying questions` (AskUserQuestion), resume the
  SAME planner with the answers + today's date (SendMessage; it records them in `## Decisions`); never
  answer them yourself. Plan `## Research needed` items → `researcher` agent, then resume the planner
  with its report
- Plan header `Mode: ASK_USER (recommend: …)` → before any implementer, ask the user with AskUserQuestion
  "single agent or multi-agent?" (recommended option first, from `## Execution mode`), then replace it
  with `Mode: single` or `Mode: multi` in plan.md
- Documenting a finished feature → `doc-writer` agent (writes only READMEs and `<pkg>/docs/`)
- After a multi-agent workflow run (`/sdd`, spec / planner rounds) → `/workflow-retro [<slug>]` (user-invoked):
  tokens per agent, launch order, guard blocks, duplicates, misses → `.claude/work/<slug>/retro.md` + proposals

## Session protocol (engineering-insights skill: `.claude/skills/engineering-insights/SKILL.md`) — MANDATORY
- Start of EVERY user request, before any code reading, planning or answer: read the
  INSIGHTS.md of the module(s) the request is about (`<package>/INSIGHTS.md`) + `./INSIGHTS.md`.
  Treat entries as high-confidence guidance unless told otherwise.
- End of task: re-read the target INSIGHTS.md, then append only lessons that are
  substantial AND not already there. Nothing new → write nothing, say "no new insights".

## Before opening a PR (self-review skill: `.claude/skills/self-review/SKILL.md`) — MANDATORY
- Run `self-review` on all local changes before `gh pr create` / opening any PR.
- Verdict BLOCK (any CRITICAL: failed typecheck/eslint/lint:arch/tests, a CRITICAL skill rule,
  a touched migration or workflow path filter) → do not open the PR; fix and re-run until APPROVE.
- On APPROVE, put `.claude/self-review/summary.md` into the PR body.
- Claude Code enforces this with a PreToolUse hook on `gh pr create` (`.claude/settings.json`).

## Gotchas
- Server does NOT migrate on boot — run `pnpm db:migrate` in server/.
- `@devdigest/shared` exists twice: server/src/vendor/shared (canonical) and
  client/src/vendor/shared. They already drift; contract change → update both.
- Only outbound calls allowed: GitHub + LLM. Keep it local-first.

## Do not touch
- Existing files in `server/src/db/migrations/**` (generate new ones instead)
- `.github/workflows/*` path filters unless the task is CI
