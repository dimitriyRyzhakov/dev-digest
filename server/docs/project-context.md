# Project context (M5)

Project context lets you attach a repo's Markdown docs (`*.md`) to an agent or a skill. A review run
reads the attached docs from the PR's base branch and sends them to the model as one untrusted
`## Project context` block. It adds no model call and no network call: git reads happen on the local
clone.

Code: [`modules/project-context/`](../src/modules/project-context/) — `routes.ts` → `service.ts` →
`ports.ts` ← `repository.ts`; pure rules in `domain.ts`, limits in `constants.ts`. Wiring:
[`container.ts#projectContextService`](../src/platform/container.ts) and
[`modules/index.ts`](../src/modules/index.ts). Prompt rendering lives in `reviewer-core`:
[`prompt.ts#renderProjectContextBlock`](../../reviewer-core/src/prompt.ts). Spec:
[M5-2026-12-06-2-project-context.md](../../specs/M5-2026-12-06-2-project-context.md).

## Pieces

```mermaid
flowchart LR
  subgraph Client["client"]
    page["Project Context page<br/>/repos/:repoId/context"]
    tabs["Context tab<br/>agent and skill editors"]
    trace["Run trace drawer"]
  end
  subgraph Server["server"]
    routes["project-context routes"]
    service["ProjectContextService"]
    executor["ReviewRunExecutor"]
    gitAdapter["git adapter<br/>listMarkdownFiles · resolveBranch · readBlob"]
    db[("project_doc_scans<br/>agent_doc_attachments<br/>skill_doc_attachments")]
  end
  subgraph Core["reviewer-core"]
    prompt["renderProjectContextBlock"]
  end
  page --> routes
  tabs --> routes
  routes --> service
  executor -->|"resolveForRun"| service
  service --> gitAdapter
  service --> db
  executor -->|"specs"| prompt
  executor -->|"trace"| trace
```

## Scan: Refresh

`POST /repos/:id/context/refresh` is synchronous ([`service.ts#refresh`](../src/modules/project-context/service.ts)).

1. No clone → return `state: not_cloned`. Nothing is synced.
2. `git.sync` the clone to the default branch. A failure throws `ExternalServiceError` and the previous
   scan stays.
3. `listMarkdownFiles` returns every tracked regular `*.md` blob at the synced head; paths are sorted by
   UTF-8 bytes ([`domain.ts#sortPathsBytewise`](../src/modules/project-context/domain.ts)).
4. The first 500 are read (8 at a time), each with `categoryOf`, size, tokens and `truncated`. A blob that
   cannot be read is kept with `unreadable` = `not_found`, `binary` or `too_large`.
5. The scan is stored only now, replacing the old one ([`repository.ts`](../src/modules/project-context/repository.ts)).
   `total_found` records the real count when more than 500 exist.

`GET /repos/:id/context` reads the stored scan and one grouped "used by" count; it reads no files.
`state` is `not_cloned`, `never_scanned` or `ok`.

Tokens are counted once at scan time on the exact text a run would send (the rendered block of the
possibly truncated doc), so the number in the UI matches the number in the trace.

### Categories

[`domain.ts#categoryOf`](../src/modules/project-context/domain.ts): first match wins — a `specs`
directory segment → `specs`; `docs` → `docs`; an `insights` segment or the file name `INSIGHTS.md` →
`insights`; otherwise `other`. Segment names compare case-insensitively.

### Limits

All in [`constants.ts`](../src/modules/project-context/constants.ts).

| Constant | Value | Effect |
|---|---|---|
| `MAX_DOCS` | 500 | Docs kept per scan |
| `MAX_DOC_BYTES` | 64 KB | Bigger blob → `too_large` |
| `MAX_DOC_TOKENS` | 8 000 | Per-doc cap; the text is cut and ends with `TRUNCATION_MARKER` |
| `MAX_BLOCK_TOKENS` | 16 000 | Whole block; a doc that does not fit is skipped as `budget` |

## Attach

| Method | Path | Notes |
|---|---|---|
| GET | `/agents/:id/context?repo_id=` | `AgentProjectContext`: `attached`, `inherited` (from sent skills), `plan`, `total_tokens`, `missing` |
| PUT | `/agents/:id/context` | body `{ repo_id, paths[] }` (≤ 500, unique); stores the order |
| GET | `/skills/:id/context?repo_id=` | `SkillProjectContext` |
| PUT | `/skills/:id/context` | same body |

- Attachments are per (agent or skill, repo). Storage is one row per path with an `order` column
  ([`db/schema/project-context.ts`](../src/db/schema/project-context.ts)), so used-by counts are a
  `GROUP BY` and deleting an agent, skill or repo cascades. Migration:
  [`0018_whole_celestials.sql`](../src/db/migrations/0018_whole_celestials.sql).
- A save rejects with a validation error any path it **adds** that is not in the last scan. Paths already
  attached stay valid, and show up in `missing` when a later scan no longer lists them.
- A save does not change the agent's or skill's `version`.
- Every route checks that the repo and the agent or skill belong to the caller's workspace (404 otherwise).

`GET /repos/:id/context/doc?path=` previews a doc at the scanned commit. Only paths in the scan are
served (404 otherwise); a doc over 64 KB or not UTF-8 → 422 `doc_unreadable`.

## Run: what a review sends

```mermaid
sequenceDiagram
  participant exec as ReviewRunExecutor
  participant svc as ProjectContextService
  participant git as git adapter
  participant core as reviewer-core

  exec->>exec: resolveSkills (sent skills, link order)
  exec->>svc: resolveForRun(agent, repo, base, sentSkills, rawDiff)
  svc->>svc: nothing attached → empty result, no git work
  svc->>git: resolveBranch(base)
  git-->>svc: sha or null → no_base_branch
  svc->>git: readBlob(sha, path) per attached path
  svc->>svc: truncateDoc, planProjectContext
  svc->>svc: changedDocPaths(diff) → log a warning
  svc-->>exec: docs, entries, unavailable
  exec->>core: reviewPullRequest({ specs: docs })
  exec->>exec: trace.project_context, project_context_unavailable
```

[`service.ts#resolveForRun`](../src/modules/project-context/service.ts) and
[`run-executor.ts`](../src/modules/reviews/run-executor.ts) (`resolveProjectContext`):

- **Order and dedupe.** The agent's docs first, then each sent skill's, in link order. A path appears once,
  at its first position, with that source ([`domain.ts#planProjectContext`](../src/modules/project-context/domain.ts)).
  Only skills the run actually sends (linked, enabled) count.
- **Base branch only.** Text comes from the tip of the PR's base branch (`origin/<base>`, then `<base>`),
  never the head or the working tree. If the PR itself edits, deletes or renames an attached doc, a
  warning goes to the run log and the base version is still sent
  ([`domain.ts#changedDocPaths`](../src/modules/project-context/domain.ts) reads only the diff headers).
- **Skips.** `not_found`, `binary`, `too_large` and `budget` skip a doc with the reason in the log and the
  trace; a later, smaller doc is still tried.
- **Unavailable.** No clone → `project_context_unavailable: no_clone`; no base branch in the clone →
  `no_base_branch`. The review runs without the block.
- **Independent of repo intel.** Docs are sent whatever the agent's `repo_intel` toggle or
  `REPO_INTEL_ENABLED` say.
- **Never fails the run.** An error while resolving is logged and the run continues without docs.
- **Only the review prompt.** The intent classifier does not get the docs.

### Prompt

`reviewer-core` renders `PromptParts.specs` ([`prompt.ts`](../../reviewer-core/src/prompt.ts)):

- the heading `## Project context`, one trusted rule line (`PROJECT_CONTEXT_RULE`), then one block per doc:
  `wrapUntrusted('project-doc', '### <path>\n<text>')`. The path goes inside the wrapped body, one-lined,
  never into the `source` label, which is not escaped.
- when the block is sent, the injection guard gains a clause naming the attached docs as untrusted data
  (`PROJECT_DOCS_GUARD_CLAUSE`). With nothing attached the prompt is byte-identical to the one before M5.
- every map-reduce chunk carries the same block, and `prompt_assembly.specs` in the trace holds the
  rendered section.

### Trace

[`contracts/trace.ts`](../src/vendor/shared/contracts/trace.ts) adds two `.nullish()` fields (old traces
still parse): `project_context` (`ProjectContextEntry[]`: path, source kind and name, commit sha, tokens,
`truncated`, `status` `sent|skipped`, `skip_reason`) and `project_context_unavailable`. They are also set on
failed and cancelled runs. `specs_read` is unchanged: it lists only the intent layer's specs.

## Git adapter

[`simple-git.ts`](../src/adapters/git/simple-git.ts) (`listMarkdownFiles`, `resolveBranch`, `readBlob`),
mocked in `adapters/mocks.ts#MockGitClient`. None of the three throws. They use `-z` output (non-ASCII
names stay exact), literal pathspecs and a safe-ref check, and read regular blobs only. `readBlob` returns
`not_found`, `too_large` (over `maxBytes`) or `binary` (NUL byte or invalid UTF-8).

## Tests

- [`project-context-domain.test.ts`](../test/project-context-domain.test.ts) — categories, plan, truncation, diff headers.
- [`project-context-service.test.ts`](../test/project-context-service.test.ts) — `resolveForRun` with `MockGitClient`.
- [`project-context.it.test.ts`](../test/project-context.it.test.ts) — endpoints, cascade, run integration (Docker).
- [`git-adapter-safety.test.ts`](../test/git-adapter-safety.test.ts) — the three git methods.
