# Onboarding tour (M5)

The onboarding tour is a five-section orientation for a repository: architecture, critical paths, run locally, reading path and first tasks. Code collects the facts from the repo-intel index and the git checkout, makes one structured model call, then grounds every path and command against the files it sent. A stored tour never contains a path or command the model invented.

Code: [`modules/onboarding/`](../src/modules/onboarding/) — `routes.ts` → `service.ts` → `ports.ts` ← `repository.ts`; pure rules in `domain.ts`, deterministic parsers in `facts.ts`, limits in `constants.ts`. Wiring: [`container.ts#onboardingService`](../src/platform/container.ts) and [`modules/index.ts`](../src/modules/index.ts). Prompt: [`prompts/onboarding.system.md`](../src/prompts/onboarding.system.md). Spec: [M5-2026-12-06-3-onboarding-tour.md](../../specs/M5-2026-12-06-3-onboarding-tour.md).

## API

| Method | Path | Notes |
|---|---|---|
| GET | `/repos/:id/onboarding` | `OnboardingTourState`: `tour` (or `null`), `index` (indexed, status, reason, commit sha, files indexed), `generation` (`running`, `job_id`, `last_error`, `last_error_at`). Reads the database only: no model call, no file read. 404 outside the workspace. |
| POST | `/repos/:id/onboarding/generate` | `OnboardingGenerateResult`: `accepted` (202, new job), `running` (202, the active job id), `not_indexed` (200, no job). Limited to 3 requests per minute. |

The contracts (`OnboardingTour`, `OnboardingTourState`, `OnboardingGenerateResult`) live in `server/src/vendor/shared/contracts/knowledge.ts` and are mirrored in `client/src/vendor/shared/`.

## Generation flow

```mermaid
sequenceDiagram
  participant UI as Studio
  participant API as routes
  participant Svc as OnboardingService
  participant Job as JobRunner
  participant Git as git adapter
  participant Intel as repo-intel
  participant LLM as model
  participant DB as onboarding table
  UI->>API: POST generate
  API->>Svc: requestGeneration
  Svc->>Job: enqueue onboarding-generate
  API-->>UI: 202 accepted
  Job->>Svc: generate
  Svc->>Git: listFiles, readBlob at index sha
  Svc->>Intel: rank, critical paths, endpoints
  Svc->>LLM: one completeStructured call
  Svc->>Svc: ground paths and commands
  Svc->>DB: save tour in one write
  UI->>API: GET onboarding (poll every 2 s)
  API-->>UI: OnboardingTourState
```

1. `requestGeneration` answers `not_indexed` when there is no index state. Otherwise, under a per-repo in-process lock, it returns the active job if one is queued or running, else enqueues an `onboarding-generate` job. A job older than `staleJobMs` (10 minutes) no longer counts as active. The lock assumes a single API instance.
2. `generate` is the job body and never throws. A throwing handler would be retried by `JobRunner`, which would be a second paid call. Any error is stored with `recordFailure`.
3. `collect` lists files at the index commit, picks key files (manifests, compose files, Makefile, README, root `scripts/`, `.env.example`; at most 20), reads them capped, and picks up to 8 top-ranked files as excerpts.
4. `fitBudget` drops excerpts, lowest rank first, and then key files, by priority, until the input fits `inputTokens` (30 000). The root README and root manifest stay. Every drop is counted.
5. One `completeStructured` call runs with `maxRetries: 0`, `temperature: 0` and a 100 s timeout, using the `onboarding` feature model.
6. `groundDraft` removes every file path, command, task path and inline-code path in the prose that is not backed by a sent file or a fact. Each removal adds one to `dropped_count`. Invalid Mermaid is replaced by prose only.
7. `saveTour` upserts by `repo_id` and clears the stored error.

## Modes and failure handling

`decideMode` maps the index status to a mode:

| Index status | Mode | Model call | Result |
|---|---|---|---|
| ok | `full` | yes | tour with status `complete` |
| `partial` / `degraded` | `partial` | yes | status `partial_index`; critical paths and reading path come from the skeleton, with an `incomplete_reason` |
| `failed` | `skeleton_only` | no | status `skeleton`; with an existing tour, the tour is kept and the reason is recorded |

When the model call fails, an existing tour is kept and `last_error` / `last_error_at` are recorded. With no tour yet, a skeleton built from the facts is stored with the failure reason. `buildSkeleton` uses `<pm> run <script>` for run steps, with the package manager taken from the lockfile.

## Data

Table `onboarding` ([`schema/context.ts`](../src/db/schema/context.ts)): `repo_id` (primary key, cascade delete with the repo), `json`, `generated_at`, `last_error`, `last_error_at`. `OnboardingRepository.getTour` parses `json` with Zod; a row that fails the schema reads as "no tour". Migration: `0019_chemical_sunset_bain.sql`.

## New port methods

- `GitClient.listFiles(repo, sha)` — regular blobs at a commit; see [`simple-git.ts`](../src/adapters/git/simple-git.ts).
- `RepoIntel.getEndpoints(repoId, limit)` — files with indexed HTTP endpoints; see [`repo-intel/types.ts`](../src/modules/repo-intel/types.ts).

## Trust model

Repo files and paths are untrusted. They reach the model only inside untrusted delimiters. Grounding runs against the in-memory sent files and facts; code never reads a path the model names. `.env*` files other than `.env.example` / `.env.sample` are never selected. Hand-written Makefile, compose and Mermaid parsers clip each line (`maxLineChars`).

## Client

Page `/repos/:repoId/onboarding` in [`client/src/app/repos/[repoId]/onboarding/`](../../client/src/app/repos/[repoId]/onboarding/); hooks `useOnboardingTour` (polls every 2 s while `generation.running`) and `useGenerateTour` in [`onboarding.ts`](../../client/src/lib/hooks/onboarding.ts). `MermaidDiagram` gets an `onInvalid` callback that hides the diagram when the browser cannot render it. Sidebar item `onboarding-tour` is in `client/src/vendor/ui/nav.ts`; [`activeKeyFor`](../../client/src/components/app-shell/helpers.ts) highlights it only under `/repos/:id/onboarding`.
