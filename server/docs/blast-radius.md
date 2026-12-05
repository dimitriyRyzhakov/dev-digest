# Blast radius (M4)

`GET /pulls/:id/blast` shows what else in the repo a PR can break: changed symbols → their callers
(`file:line`) → HTTP endpoints and crons in the callers' files. It reads the ready repo-intel index
once. It makes no model call, no network call and does not re-parse. `GET /pulls/:id/history`
lists earlier merged PRs that touched the same files. It reads the local clone's git log and uses
GitHub only for PR metadata.

One route feeds both the Overview `BlastCard` in the client and the `get_blast_radius` tool in
[`devdigest-mcp`](../../mcp/README.md), so both show the same map.

Code: [`modules/blast/`](../src/modules/blast/) — `routes.ts` → `service.ts` → `ports.ts` ←
`repository.ts`. The pure mapping is in `domain.ts` and the history caps are in `constants.ts`.
Wiring: [`container.ts#blastService`](../src/platform/container.ts) and
[`modules/index.ts`](../src/modules/index.ts). The index read is
[`RepoIntelService.getBlastRadius`](../src/modules/repo-intel/service.ts). Its reason and cap rules
are in [`repo-intel/domain.ts`](../src/modules/repo-intel/domain.ts) and described in the
[repo-intel README](../src/modules/repo-intel/README.md#getblastradius-m4).

## Data flow

```mermaid
flowchart LR
  subgraph pg["Postgres"]
    prRows[("pull_requests · repos · pr_files")]
    indexRows[("repo_index_state · symbols · references<br/>file_rank · file_facts")]
  end
  clone[("local clone")]
  subgraph server["server (modules/blast + repo-intel)"]
    store["BlastRepository.getPull"]
    service["BlastService.getBlast"]
    facade["RepoIntelService.getBlastRadius"]
    ripgrep["ripgrep fallback<br/>container.codeIndex"]
    mapper["blast/domain.ts<br/>toBlastRadius"]
    route["GET /pulls/:id/blast"]
  end
  subgraph consumers["Consumers"]
    ui["client BlastCard<br/>usePrBlast"]
    mcpTool["devdigest-mcp<br/>get_blast_radius"]
  end

  prRows --> store
  store -->|"repoId, paths"| service
  service -->|"blast(repoId, paths), once"| facade
  indexRows -->|"index full / partial"| facade
  facade -.->|"flag off, failed, degraded, no row"| ripgrep
  clone --> ripgrep
  facade -->|"BlastResult"| mapper
  mapper -->|"BlastRadius"| service
  service --> route
  route --> ui
  route --> mcpTool
```

1. `BlastRepository.getPull(workspaceId, prId)` reads the PR joined with its repo, then the PR's
   `pr_files` paths ordered by path. It returns `null` when the PR is not in the workspace, and the
   service throws `NotFoundError` (404).
2. The service calls the narrow `blast` port once. The container wires it to
   `repoIntel.getBlastRadius(repoId, paths)`. The facade never throws.
3. `toBlastRadius` maps the facade result to the `BlastRadius` contract.
4. The service writes one info log line, `blast: served from index`, with
   `{ prId, repoId, degraded, reason, symbols, callers, ms }`. The route builds the `BlastLog`
   port from `req.log`, so the service never sees Fastify types.

`BlastDeps` ([`ports.ts`](../src/modules/blast/ports.ts)) has no LLM dependency.

## Mapping (`toBlastRadius`)

| Contract field | Source |
|---|---|
| `changed_symbols[]` | `changedSymbols` → `{ name, file, kind }` |
| `downstream[]` | one `DownstreamImpact` per `(viaFile, viaSymbol)` group with callers |
| `downstream[].callers[]` | `{ name: caller.symbol, file, line }` |
| `endpoints_affected` / `crons_affected` | sorted, unique union of `factsByFile[caller.file]` over the group's callers; empty on the ripgrep path, which has no `factsByFile` |
| `summary` | `blastSummary`, built by code (see below) |
| `degraded` / `reason` | passed through unchanged |

- Groups are ordered by their highest caller rank (descending), then symbol name, then `viaFile`.
  Callers are ordered by rank (descending), then file, then line. The order of `downstream`
  therefore carries rank.
- A caller whose `file === viaFile` (the symbol's own declaring file) is dropped. The facade
  already filters these, so this is a second guard.
- `summary` is exactly `"N changed symbols, M callers, E endpoints, C cron affected."`, or
  `"N changed symbols, no downstream callers found."` when there are no callers. When degraded,
  `" (index: <reason>)"` is appended.

`blast/domain.ts` declares its own input types (`BlastIndexInput`, `BlastCallerInput`, …). The
`domain-pure` rule does not let it import `repo-intel/types.ts`. The facade's `BlastResult` fits
`BlastIndexInput` structurally.

## Degraded results

`BlastRadius` has two optional fields: `degraded` and `reason` (`BlastDegradedReason`:
`flag_off`, `index_failed`, `index_partial`, `repo_too_large`, `no_data`). Older `PrBrief` data
without them stays valid. A `full` index returns `degraded: false` and no reason. The repo-intel
README has the full
[reason table](../src/modules/repo-intel/README.md#getblastradius-m4).

The client shows a badge for the reason and a Resync button. The MCP tool adds a degraded note.

## Prior PRs (`GET /pulls/:id/history`)

```mermaid
flowchart TD
  getPull["BlastRepository.getPull<br/>404 when unknown"] --> logPaths["GitClient.logPaths<br/>base branch, first 10 files, 50 commits"]
  logPaths --> select["selectPriorPrs<br/>PR numbers from subjects, current PR excluded, newest 5"]
  select --> github["GitHubClient.getPullRequest<br/>per PR, Promise.allSettled"]
  github --> items["PrHistoryItem[]"]
  logPaths -.->|"throws"| empty["{ history: [] }"]
  select -.->|"no PR numbers"| empty
  github -.->|"no token (ConfigError)"| empty
```

- [`SimpleGitClient.logPaths`](../src/adapters/git/simple-git.ts) runs
  `git log -z --name-only` on `origin/<base>` first, then `<base>`. It refuses a ref that is not a
  plain branch name (leading `-`, `..`, `@{`, whitespace, control characters or revision syntax,
  more than 255 chars). The ref goes after `--end-of-options` and each path goes after `--` as a
  `:(literal)` pathspec. `-z` keeps non-ASCII paths unquoted. Any git failure returns `[]`.
- `parsePrNumbers` finds `(#123)` (squash merge) and `Merge pull request #123` in a commit subject.
  The untrusted subject is clipped to `HISTORY_LIMITS.subjectParseChars` before the bounded regexes
  run.
- An item is `{ pr_number, title, author, merged_at, files_overlap, notes }`:
  - `merged_at` is `PrDetail.merged_at`, or the date of the newest commit that mentions the PR when
    GitHub returns none;
  - `files_overlap` lists the PR's changed files that the prior PR's commits touched;
  - `notes` is the first sentence of the PR body (`firstSentence`): clipped to
    `HISTORY_LIMITS.bodyParseChars` first, at most `HISTORY_LIMITS.notesChars` characters. It is
    untrusted author text.
- A failed `getPullRequest` drops only that PR. After the 404 check, no failure becomes a 5xx.

Caps live in [`blast/constants.ts#HISTORY_LIMITS`](../src/modules/blast/constants.ts):

| Field | Value | Meaning |
|---|---|---|
| `maxFiles` | 10 | changed files passed to `git log` |
| `maxCommits` | 50 | commits read from the base branch |
| `maxPrs` | 5 | prior PRs returned, and the GitHub call budget per request |
| `notesChars` | 200 | `notes` length |
| `bodyParseChars` | 2000 | PR body clip before parsing |
| `subjectParseChars` | 300 | commit subject clip before the regexes |

## Trust model

Symbol names, file paths, endpoint strings, PR titles, authors and notes are repo or author content.
The client renders them as plain text, and caller links go only through `githubBlobUrl`. The MCP
tool passes them through `safeText` and `wrapUntrusted`.

## Decisions

- **2026-12-02 · Contract.** Context: the UI and MCP need to know when the index is not full.
  Decision: `BlastRadius` gains optional `degraded` + `reason`, and the route returns `BlastRadius`
  itself with no wrapper. Consequence: both `brief.ts` copies (server and client) change together,
  and stored `PrBrief` data stays valid.
- **2026-12-02 · Fix the facade, not the consumer.** Context: `getBlastRadius` had a global
  20-caller cap, kept self-callers on the persistent path and reported vague reasons. Decision: fix
  it at the source (honest reason, per-symbol cap, no self-callers, `viaFile`). Consequence: the
  blast module maps without workarounds, and any later consumer of `getBlastRadius` gets the same
  rules.
- **2026-12-02 · Separate history route.** Context: prior PRs need GitHub. Decision: a separate
  `GET /pulls/:id/history` that falls back to `{ history: [] }`. Consequence: `/blast` stays
  offline and fast.

## Tests

- [`test/blast-domain.test.ts`](../test/blast-domain.test.ts) — grouping, facts union, ordering,
  summary forms, self-file drop, degraded passthrough, ReDoS time budget for `parsePrNumbers` /
  `firstSentence`.
- [`test/blast-service.test.ts`](../test/blast-service.test.ts) — 404, one `blast` call, log
  fields, history happy path and every empty fallback.
- [`test/repo-intel-blast-facade.test.ts`](../test/repo-intel-blast-facade.test.ts) — reason per
  index status, per-symbol cap, self-caller filter, same-name symbols kept apart.
- [`test/git-log-paths.test.ts`](../test/git-log-paths.test.ts) — `logPaths` order, limit,
  Cyrillic paths, refused refs, literal paths.
- [`test/blast.it.test.ts`](../test/blast.it.test.ts) — both routes over real Postgres; run with
  `pnpm exec vitest run .it.test`.

The client side (Overview layout, hooks) is in
[client/README.md](../../client/README.md#blast-radius-on-overview-m4).

Spec: [specs/M4-blast-radius.md](../specs/M4-blast-radius.md).
