# `repo-intel` — the codebase indexer

`repo-intel` reads a cloned repository **once on clone** (and incrementally on
fetch, keyed by file content hash) and turns it into queryable facts: symbols,
the import graph, a PageRank-based file importance score, and a compact **repo
map** (the project skeleton). On a review it is only **read** — the index is
already computed, so adding context to a prompt costs no analysis at request time.

This is **starter infrastructure**: it works from day 1 (the **Indexed** badge),
but you don't write it. Later milestones build features _on top_ of its facade —
Blast Radius (L04), Conventions samples (L02), Onboarding reading-path (L05),
the Phantom-API gate (L06) — by calling `repoIntel.*`, not by re-indexing.

## Pipeline

```mermaid
flowchart LR
  CLONE["git clone / fetch"] --> WALK["walk.ts<br/>discover source files"]
  WALK --> AST["ast-grep adapter<br/>symbols + references"]
  AST --> EDGES["import graph<br/>(dependency-cruiser)"]
  EDGES --> RANK["rank.ts<br/>PageRank + git hotness → file rank"]
  RANK --> MAP["repo-map.ts<br/>compact repo skeleton (cached)"]
  AST --> DB[("Postgres<br/>symbols · references · file_edges · file_rank · repo_map_cache")]
  EDGES --> DB
  RANK --> DB
  MAP --> DB
```

Full vs incremental indexing lives in `pipeline/{full,incremental}.ts`; an
unindexed or partially-indexed repo degrades gracefully (the facade returns empty
results rather than throwing).

## Facade (`repoIntel.*`)

Everything downstream reads through one facade (`service.ts`) so consumers never
touch the pipeline internals:

- `getRepoMap(repoId)` → the cached repo skeleton (fed into the **review prompt**).
- `getFileRank(repoId, files)` → importance percentile per changed file.
- `getCallerSignatures(repoId, files, limit)` → callers of changed symbols.
- `getBlastRadius(repoId, files)` → changed symbols / callers / file facts, used by the
  `blast` module (M4); see [`getBlastRadius` (M4)](#getblastradius-m4).
- `getUnresolvedReferences(repoId, …)` → phantom-symbol detection (used by L06).
- `getConventionSamples(repoId)` → top-ranked files for convention extraction (L02).

`getRepoMap` / `getFileRank` / `getCallerSignatures` are wired into
`modules/reviews/run-executor.ts`, which adds the repo map and a
high-blast-radius note to the prompt; `getBlastRadius` is wired into
`modules/blast/` (M4, `GET /pulls/:id/blast`). Toggled by `REPO_INTEL_ENABLED` (global)
and a per-agent `repo_intel` flag.

## `getBlastRadius` (M4)

[`RepoIntelService.getBlastRadius(repoId, changedFiles)`](service.ts) returns a `BlastResult`
([`types.ts`](types.ts)): `changedSymbols`, `callers`, `impactedEndpoints`, `factsByFile` (on the
persistent path only), `degraded` and `reason`. It never throws. Its only consumer is
`BlastService` in [`modules/blast/`](../blast/); the full flow is in
[docs/blast-radius.md](../../../docs/blast-radius.md).

It reads the index state once (`repository.tryGetIndexState`). The pure
[`domain.ts#blastReason`](domain.ts) then picks the source and the reason:

| Condition | Source | `degraded` | `reason` |
|---|---|---|---|
| `REPO_INTEL_ENABLED` off | ripgrep | `true` | `flag_off` |
| no `repo_index_state` row | ripgrep | `true` | `no_data` |
| status `full` | persistent | `false` | — |
| status `partial` | persistent | `true` | `index_partial` |
| status `failed` | ripgrep | `true` | `index_failed` |
| status `degraded` | ripgrep | `true` | the row's `degradedReason` (e.g. `repo_too_large`), else `no_data` |
| persistent query throws | ripgrep | `true` | `index_failed` |

When the ripgrep path finds no clone or the scan fails, the result is empty but keeps the reason
from the table, because that reason is why the ripgrep path ran. No indexer writes
`repo_too_large` yet, so that row is reachable only after an indexer change.

- **Persistent path** (`persistentBlast`): changed symbols come from `symbols` in the changed files.
  Qualified `Class.method` duplicates are skipped. Callers come from `getResolvedCallers`:
  `references` whose `decl_file` is a changed file, joined with `file_rank` for the caller's rank.
  A reference with a NULL `decl_file` is not counted (precision over recall). The enclosing caller
  symbol comes from the caller file's `symbols` rows. `file_facts` (endpoints and crons) is read for
  the capped caller files only.
- **Ripgrep path** (`ripgrepBlast`): symbols and references come from `container.codeIndex`. Every
  caller has `rank: 0`. Endpoints are re-extracted from the capped caller files in the clone. There
  is no `factsByFile`, so `BlastRadius` endpoints and crons are empty on this path.

Rules on both paths:

- **No self-callers.** A reference from the symbol's own declaring file is dropped (persistent:
  `fromPath === declFile`; ripgrep: `fromPath === sym.file`).
- **`viaFile`.** Every `BlastCallerRow` carries `viaFile`, the declaring file of `viaSymbol`.
  Dedup keys include it, so two changed symbols with the same name in different files stay apart.
- **Per-symbol cap.** [`domain.ts#capCallersPerSymbol`](domain.ts) groups callers by
  `(viaFile, viaSymbol)` and keeps the top `MAX_CALLERS_PER_SYMBOL` (20, [`constants.ts`](constants.ts))
  per group, ordered by rank (descending), then file, then line. Endpoint and fact lookups run on the
  capped set, so counts match the listed callers.

`domain.ts` declares minimal structural input types (`BlastIndexStateInput`, `BlastCapRow`),
because `domain-pure` forbids importing `./types.ts`. Tests:
[`test/repo-intel-blast-facade.test.ts`](../../../test/repo-intel-blast-facade.test.ts).

## Routes

- `GET /repos/:id/index-state` — index status (drives the **Indexed** badge).
- `POST /repos/:id/resync` — enqueue a re-index.
