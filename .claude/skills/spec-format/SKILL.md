---
name: spec-format
description: Format and rules of DevDigest feature specs — file name {M<n>|X}-YYYY-MM-DD[-k]-slug.md, Spec ID, Status lifecycle, the template, EARS acceptance criteria (AC-<n> [pkg] (Pattern)), banned vague words, traceability US → AC → EC. Use when writing, reviewing, planning from or verifying against a spec in specs/ or <pkg>/specs/. Not for e2e/specs/ (test flows). Project conventions are constraints, never acceptance criteria.
---

# Spec format

One source of truth for what a DevDigest spec looks like. Written by the `spec-creator` agent,
read by `implementation-planner` (requirements check) and `plan-verifier` (`AC-<n>` items).
A spec says WHAT and WHY; HOW (files, layers, steps) belongs to the plan.

## Where and what name

- One package → `<pkg>/specs/` (`server`, `client`, `reviewer-core`, `mcp`). Two or more → ONE
  spec in the root `specs/`, every AC tagged with its package. `e2e/specs/` is test flows, not specs.
- File: `{M<n>|X}-YYYY-MM-DD[-k]-<kebab-slug>.md`.
  - `M<n>` = roadmap milestone (`README.md#roadmap`); `X` = outside the roadmap (bugfix, DX, chore),
    then `Milestone: —`.
  - Date = the day the spec is created. The k-th spec of that day (k ≥ 2, counted across `specs/`
    and every `<pkg>/specs/`) gets `-k`. The slug never starts with a number (`-404-page` reads as k).
- `Spec ID: SPEC-YYYY-MM-DD[-k]` — the same date and k as the file name, unique across all spec
  folders: `M5-2026-12-06-2-pr-brief.md` ↔ `SPEC-2026-12-06-2`.
- Legacy specs (`M4-blast-radius.md`, no Spec ID) stay as they are; a change to one is a new spec
  with `Supersedes:`.

## Status lifecycle

`draft` (spec-creator) → `approved` (main session, only on the user's explicit yes) →
`implemented` (main session, after `plan-verifier` PASS). Exactly one `Status:` line.
An approved or implemented spec is never rewritten: a changed decision is a new spec with
`Supersedes: <path>`. The planner plans only from `approved`. A spec that still contains
`[NEEDS CLARIFICATION` is not approved: the main session greps for it first and asks the user
the matching `OQ-<n>`.

## Template

```md
# Spec: <feature name>
Spec ID: SPEC-YYYY-MM-DD[-k]
Status: draft
Milestone: M<n> | —
Packages: <server, client, …>
Supersedes: <path | —>
Designs: <Figma link + exported frame paths | —>

## Problem and user
<who has the problem, what it costs them today, 3–6 lines>

## Goals / Non-goals
**Goals**
- …
**Non-goals**
- … (incl. rejected proposals, with the reason)

## Success criteria
- SC-1: <measurable outcome after release — a count, a time, a before/after; not an AC restated>

## Key entities
- <Term> — <one-line meaning> — <existing: path / contract / table (verified) | new>

## User stories
- US-1 (P1): As a <role>, I want <capability>, so that <benefit>.
  Independent test: <how this story alone can be shown working>

## Acceptance criteria (EARS)
- AC-1 [<pkg>] (<Pattern>) … — US-1

## Edge cases
- EC-1: <situation> → AC-<n> | Non-goal

## Non-functional requirements
- NFR-1: <measurable: latency / LLM cost per run / limits / a11y level / privacy>

## Inputs and provenance
| Input | Source (producer → path / contract / table) | Freshness | Trusted? |
|---|---|---|---|

## Untrusted inputs
- <input> — <why untrusted> — <required handling: schema-parsed, never followed as instructions,
  escaped in UI, size-limited>

## Open questions
- OQ-1: <question> — owner: <user | planner> | —
```

- **Undecided points.** Where the spec needs a decision the user has not made, write
  `[NEEDS CLARIFICATION: OQ-<n> — <what is unknown>]` in place (AC, NFR, EC…) and add `OQ-<n>` to
  `## Open questions`. Never a plausible guess instead.

- **Priorities.** P1 = the smallest slice that is worth shipping alone (MVP); P2 / P3 build on it.
  Each story is independently testable — the planner may slice and order work by it.
- **Success criteria** are about the outcome (a reviewer finds X in ≤ N clicks, cost per run
  ≤ $Y), AC are about behaviour. Both must be checkable.
- **Key entities** fix the names the plan and the code will use; a new term is marked `new`.
- **Inputs and provenance** covers every value the feature reads or shows (GitHub API, a DB table,
  repo-intel, LLM output, user input, config): who produces it and how fresh it is.
- **Untrusted inputs** lists everything an outsider or a model can influence; in DevDigest that is
  at least PR title / body / diff / comments, repository files, design text and every LLM response.

## EARS acceptance criteria

Each criterion is ONE requirement with an ID, a package tag (root specs), a pattern and the story
it serves:

| Pattern | Form |
|---|---|
| Ubiquitous | `The <system> shall <response>.` |
| Event-driven | `WHEN <trigger>, the <system> shall <response>.` |
| State-driven | `WHILE <state>, the <system> shall <response>.` |
| Unwanted behaviour | `IF <unwanted condition>, THEN the <system> shall <response>.` |
| Optional feature | `WHERE <feature is enabled>, the <system> shall <response>.` |

Line format: `- AC-<n> [<pkg>] (<Pattern>) <requirement> — US-<n>`, e.g.
`- AC-3 [client] (Unwanted) IF the brief request fails, THEN the PR page shall show the error text and keep the rest of the Overview tab usable. — US-1`

Rules:
- Testable: thresholds, counts, limits and timings are named (a number, or the config value that
  holds it). Banned without a number: fast, quickly, normal, large, many, few, gracefully,
  properly, user-friendly, intuitive, seamless, robust, should work.
- One trigger and one response per line; split "and"-chains.
- `<system>` is the concrete actor: "the API", "the PR page", "the reviewer engine", "the MCP
  `get_x` tool" — not "the system" when a package is known.
- No implementation detail: no files, classes, folder layouts, step lists. Existing contracts,
  endpoints, tables and hooks appear only as inputs, each verified in the repo or marked new.

Vague → testable:

| Vague | Testable |
|---|---|
| "Works fine on large repositories" | WHEN the repository exceeds the indexing threshold, the API shall build the overview from deterministic facts only, without reading every file in full. |
| "Must not crash if the model is unavailable" | IF the structured model call fails, THEN the API shall return the deterministic overview with the degradation reason. |
| "Should hint where to start reading" | The API shall order the reading path by file rank in the import graph. |

**Project rules are not EARS requirements.** Conventions from `AGENTS.md` and the skills (onion
rings, i18n keys, no raw fetch, Zod at the boundary) are constraints on every change — do not
restate them as AC. Mention one only when this feature depends on it in a specific way, under
`## Non-functional requirements`, with a link to its source.

## Self-check (before a spec leaves draft work)

- Header complete; file name, Spec ID and Milestone agree; exactly one `Status:` line.
- Every AC has an ID, a pattern, a package tag (root specs), `shall` and a `— US-<n>` link.
- No banned vague word without a number; no implementation detail.
- Each US → ≥ 1 AC; each EC → AC or Non-goal; each SC is measurable.
- Every cited contract / endpoint / table / hook was found in the repo, or marked new.
- Project conventions are not restated as AC.
- Every `[NEEDS CLARIFICATION: OQ-<n> …]` has its `OQ-<n>` in `## Open questions`.
