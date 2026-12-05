# M4 — Blast radius (server)

UI half: [client/specs/M4-blast-radius.md](../../client/specs/M4-blast-radius.md).
MCP half: [mcp/specs/M4-get-blast-radius.md](../../mcp/specs/M4-get-blast-radius.md).

## Goal
A reviewer sees the diff but not what else in the repo the change can break. M4 answers that from
the ready repo-intel index, without an LLM and without re-parsing: changed symbols → their callers
(`file:line`) → HTTP endpoints and crons that depend on them. One route serves both the UI and
`devdigest-mcp`, so both show the same map.

Decisions (2026-12-02):
- `BlastRadius` gains **optional** `degraded` + `reason`; the route response is `BlastRadius` itself.
- The repo-intel facade is **fixed** (honest reasons, per-symbol cap, no self-callers) instead of
  being compensated for in `blast/`.
- All P3 wishes are in scope, incl. Prior PRs (`GET /pulls/:id/history`).

## Scope
**In**
- New module `src/modules/blast/` (routes → service → ports → repository → domain), template `smart-diff/`.
- `GET /pulls/:id/blast` → `BlastRadius` (response schema validated).
- `GET /pulls/:id/history` → `PrHistory` (Prior PRs).
- Contract: optional `degraded`, `reason` on `BlastRadius` (server + client copies stay byte-identical).
- Facade fixes in `modules/repo-intel/service.ts` (+ `types.ts`).
- Registry entry in `modules/index.ts`; wiring in `platform/container.ts`.

**Out**
- LLM summary (the summary is built by code).
- Multi-hop callers: blast stays 1 hop (`BFS_DEPTH` belongs to critical paths only).
- Re-indexing on request; indexer pipeline changes; PrBrief composition (M5).

## Contract change (`vendor/shared/contracts/brief.ts`, mirror to client)
```ts
export const BlastDegradedReason = z.enum([
  'flag_off', 'index_failed', 'index_partial', 'repo_too_large', 'no_data',
]);
export const BlastRadius = z.object({
  changed_symbols: z.array(ChangedSymbol),
  downstream: z.array(DownstreamImpact),
  summary: z.string(),
  degraded: z.boolean().optional(),
  reason: BlastDegradedReason.optional(),
});
```
Optional fields → existing `PrBrief` and contract tests stay valid. The order of `downstream`
carries rank (see Mapping).

## Facade fixes (`RepoIntelService.getBlastRadius`)
1. **Honest reason.**
   - flag off → ripgrep best-effort, `degraded: true, reason: 'flag_off'`;
   - index state (`getIndexState`) `failed` → `index_failed`;
   - `degraded` with a too-large reason → `repo_too_large`;
   - `partial` → persistent data with `degraded: true, reason: 'index_partial'`;
   - no index row → `no_data`; no clone on the ripgrep path keeps the index-level reason above
     (`flag_off` / `index_failed` / `repo_too_large`), or `no_data` when there is none;
   - a persistent read-model query that throws → ripgrep fallback with `index_failed`;
   - `full` → `degraded: false`.
2. **Per-symbol cap.** Keep the top `MAX_CALLERS_PER_SYMBOL` (`repo-intel/constants.ts`) callers by
   rank **per changed symbol**, on both the persistent and the ripgrep path (today: a global
   `slice(0, 20)` on the persistent path only).
3. **No self-callers.** Drop caller rows whose file is the declaring file of that symbol (the
   persistent path does not filter today; the ripgrep path does).
4. **Disambiguate.** `BlastCallerRow` gains `viaFile` (declaring file of `viaSymbol`), so two changed
   symbols with the same name in different files don't merge.
5. `factsByFile` is built from the capped caller set, so UI counts match the listed callers.
   The facade still never throws.

## Mapping (pure `blast/domain.ts`)
Own input types — `domain-pure` forbids importing `repo-intel/types.ts`.
`toBlastRadius(result) → BlastRadius`:
- `changed_symbols` ← `changedSymbols` (`{ name, file, kind }`).
- Group `callers` by `(viaFile, viaSymbol)` → one `DownstreamImpact` per changed symbol with callers;
  `symbol` = name, `callers[]` = `{ name: caller.symbol, file, line }`.
- `endpoints_affected` / `crons_affected` = sorted unique union of `factsByFile[caller.file]` over
  the group's callers. Ripgrep path (no `factsByFile`) → both empty.
- Order: groups by max caller rank desc, then name; callers by rank desc, then file, line.
- `summary` (code string): `"2 changed symbols, 14 callers, 3 endpoints, 1 cron affected."`, or
  `"2 changed symbols, no downstream callers found."`; degraded → append `" (index: <reason>)"`.
- `degraded` / `reason` passed through unchanged.

## Service (`blast/service.ts`)
- `getBlast(workspaceId, prId, log)` (`log` = narrow `BlastLog` port built from `req.log` in the route): PR exists in the workspace, else `NotFoundError`; read `repoId` and
  `pr_files.path` (store port); call **once** a narrow function port
  `blast(repoId, paths) => container.repoIntel.getBlastRadius(...)` (precedent: conventions
  `samples` in `container.ts`); map; return.
- One info log line `blast: served from index` with
  `{ prId, repoId, degraded, reason, symbols, callers, ms }` — shows an index read, no AST / import
  graph rebuild.
- No LLM call.

## Prior PRs (`GET /pulls/:id/history`)
- Source: the local clone first, GitHub only for PR metadata.
  - New `GitClient.logPaths(repo, ref, paths, limit)` port method (`-z`, `--name-only`, base branch)
    → commits touching the changed files (cap 10 files, 50 commits);
  - PR numbers from commit subjects (`(#123)` / `Merge pull request #123`), current PR excluded,
    newest 5;
  - `GitHubClient.getPullRequest` → `title`, `author`, `merged_at`, body (extend `PrDetail` if a
    field is missing).
- `files_overlap` = changed files touched by that PR's commits; `notes` = first sentence of the PR
  body, ≤ 200 chars, code-derived, untrusted text (no LLM).
- No GitHub token / GitHub error → `{ history: [] }`, never 5xx. A separate route keeps blast fast
  and offline.

## Acceptance criteria
- `GET /pulls/:id/blast` passes `BlastRadius` response validation; unknown PR → 404 envelope.
- On a DevDigest PR that changes an exported helper (e.g. `server/src/modules/reviews/helpers.ts`)
  with index `full`: ≥ 2 real callers (files that import the helper, not its own dependencies) and
  ≥ 1 HTTP endpoint.
- A declaring file never appears among its own symbol's callers.
- ≤ 20 callers per symbol; the limit comes from `repo-intel/constants.ts`.
- Partial index → `degraded: true, reason: 'index_partial'`; flag off → `flag_off`; never throws.
- Logs show the index-read line; no LLM call; one `getBlastRadius` call per request.
- Tests:
  - domain unit: grouping, union of facts, ordering, summary, self-file, empty, degraded passthrough;
  - facade unit: reason per index status, per-symbol cap, self-caller filter;
  - `blast.it.test.ts`: route over real Postgres;
  - history service unit with mock git / GitHub (no token → empty).
