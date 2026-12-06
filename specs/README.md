# specs/ — cross-module feature specs

This folder holds specs for features that touch **two or more modules** (`server`, `client`,
`reviewer-core`, `mcp`). Such a feature gets ONE spec here, not one copy per package; every
acceptance criterion is tagged with the package it applies to (`AC-3 [client] …`).
A feature that stays inside one module gets its spec in that module's `<pkg>/specs/`.
`e2e/specs/` is different: it holds test flows, not feature specs.

## Who writes and approves

1. The `spec-creator` agent ([.claude/agents/spec-creator.md](../.claude/agents/spec-creator.md))
   analyses the request and the designs and returns questions. The main session asks the user
   and resumes the agent until nothing material is open, then the agent writes `Status: draft`.
2. The user reviews the draft. On an explicit yes, the main session sets `Status: approved`.
3. The `implementation-planner` plans only from an approved spec; `plan-verifier` checks the code against its
   `AC-<n>` items.
4. After `plan-verifier` passes, the main session sets `Status: implemented`.

An approved or implemented spec is never rewritten: a changed decision is a new spec with
`Supersedes: <path>`.

## File name, ID, template

- File: `{M<n>|X}-YYYY-MM-DD[-k]-<kebab-slug>.md`, e.g. `M5-2026-12-06-pr-brief.md`; `M<n>` is the
  roadmap milestone ([README.md#roadmap](../README.md#roadmap)), `X` a spec outside the roadmap
  (bugfix, DX, chore).
- `Spec ID: SPEC-YYYY-MM-DD[-k]` — same date and k as the file name, unique across `specs/` and
  every `<pkg>/specs/`.

The template, EARS acceptance criteria (`- AC-<n> [<pkg>] (<Pattern>) … — US-<n>`), banned vague
words and the self-check live in ONE place: the
[`spec-format` skill](../.claude/skills/spec-format/SKILL.md). `spec-creator` and `plan-verifier`
preload it, `implementation-planner` reads it. Project conventions from `AGENTS.md` are constraints
on every change, not acceptance criteria of a feature.

`spec-creator-guard` enforces the name, exactly one `Status: draft` line and a unique Spec ID on
every write the agent makes.
