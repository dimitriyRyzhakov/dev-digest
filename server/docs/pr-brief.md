# PR Brief (M5)

The PR Brief is a stored, on-demand summary of one pull request: a short "why" summary, up to 6 risk areas and up to 5 places to read first. Code prepares the facts, makes exactly one structured model call, then grounds every file reference against the PR and the blast map. A stored brief never points at a file that is in neither.

Code: [`modules/brief/`](../src/modules/brief/) — `routes.ts` → `service.ts` → `ports.ts` ← `repository.ts`; pure rules in `domain.ts`, limits in `constants.ts`. Wiring: [`container.ts#briefService`](../src/platform/container.ts) and [`modules/index.ts`](../src/modules/index.ts). Prompt: [`prompts/brief.system.md`](../src/prompts/brief.system.md). Spec: [M5-2026-12-07-pr-brief.md](../../specs/M5-2026-12-07-pr-brief.md).

## API

| Method | Path | Notes |
|---|---|---|
| GET | `/pulls/:id/brief` | `PrBriefResponse`: `{ brief: null }` until one is generated. Reads the `pr_brief` row only: no model call, and the brief is returned whatever the PR's current head SHA is. 404 outside the workspace. |
| POST | `/pulls/:id/brief` | `PrBriefResponse` with the new brief. Synchronous; limited to 5 requests per minute. Failures use the error envelope: `llm_error` (502), `brief_timeout` (504), or the error the LLM factory throws for a missing key. Nothing is stored on failure, so the previous brief stays. |

The contract (`PrBrief`, `BriefRisk`, `ReviewFocusItem`, `BriefMissingInput`, `PrBriefResponse`) lives in [`vendor/shared/contracts/brief.ts`](../src/vendor/shared/contracts/brief.ts) and is mirrored in `client/src/vendor/shared/`. The brief is stored as JSON in the `pr_brief` table (`pr_id` primary key, `json`), so there is no migration.

## Generation flow

```mermaid
sequenceDiagram
  participant UI as Studio
  participant API as routes
  participant Svc as BriefService
  participant Ports as intent / blast / smart-diff / git / docs
  participant LLM as risk_brief model
  participant DB as pr_brief table
  UI->>API: POST brief
  API->>Svc: generate
  Svc->>Ports: collect facts in parallel
  Svc->>Svc: build facts, fit the 8000-token budget
  Svc->>LLM: one completeStructured call
  Svc->>Svc: ground, clip
  Svc->>DB: upsert brief with head SHA
  API-->>UI: PrBriefResponse
```

1. **Single flight.** `BriefService.generate` keeps a map of running generations keyed by workspace and PR. A second POST for the same PR returns the same promise, so it costs no second model call. The entry is removed when the promise settles. The map is in process, so it assumes a single API instance.
2. **Collect.** Intent (stored, never computed here), blast radius, smart-diff roles, the diff hunks, linked issues and attached docs are loaded in parallel. Each input is wrapped by `isolated`: a failure is logged, the input falls back to empty, and the brief is still generated.
3. **Missing inputs.** `buildBriefFacts` records what is absent in `missing_inputs`: `no_intent`, `intent_stale` (the intent's `head_sha` differs from the PR's), `blast_unavailable`, `blast_degraded`, `no_changed_files`. The budget step adds the `*_cut` values.
4. **Budget.** `fitBriefBudget` counts system plus user message with the server tokenizer and drops whole categories until it fits `BRIEF_LIMITS.inputTokens` (8 000).
5. **Model call.** One `completeStructured` call with `temperature: 0`, `maxRetries: 0` (no Zod re-ask) and a 60 s timeout, raced against `raceTimeout`. The model comes from the `risk_brief` feature model, else the registry default.
6. **Ground and clip.** `groundBrief` and `clipBrief` (below). The brief is saved with `head_sha`, `generated_at`, model, cost and token counts, and one `brief: generated` log line records PR, model, tokens, cost, dropped count and missing inputs.

### Budget cut order

```mermaid
flowchart LR
  fits{"fits 8000 tokens?"}
  specs["cut specs → specs_cut"]
  issues["cut issues → issue_cut"]
  desc["cut description → description_cut"]
  callers["cut callers → callers_cut"]
  stats["cut file stats → stats_cut"]
  send["send"]
  fits -->|"yes"| send
  fits -->|"no"| specs --> issues --> desc --> callers --> stats --> send
```

Each step drops a whole category and is re-checked before the next one. A category that is empty is skipped. When everything is cut and the facts still do not fit, the remainder is sent as is. Paths of changed files always stay.

## Grounding

The model names files and lines; code decides what is kept ([`groundBrief`](../src/modules/brief/domain.ts)). The sets it grounds against come from the facts actually sent after the caps and budget cuts ([`sentGroundingFiles`](../src/modules/brief/domain.ts)): a PR file beyond the file cap, or a caller-only file after `callers_cut`, counts as not in the PR / blast map. A symbol file that was sent stays groundable with line `null` once its callers were cut.

| Reference | Result |
|---|---|
| File is neither a PR file nor in the blast map | item dropped, counted in `dropped` |
| PR file, line inside a changed hunk (new side) | kept |
| PR file, line outside every hunk, or `null` | line set to `null` |
| Blast-only file | line replaced by the first sent caller line in that file, or `null` |

Hunk ranges come from the diff's `newStart` / `newLines` (`hunkRanges`) and are never sent to the model. Model order is kept after filtering. `clipBrief` then applies the caps: summary 600 characters, 6 risks, 5 focus items, risk title 80, focus reason 200, explanation 400. Text over a cap is cut, and items over a count cap are counted as dropped; neither fails the generation. With zero changed files both lists are empty. The model-facing schema `BriefDraft` has no length caps for that reason, and uses `nullable` rather than `optional` for strict JSON schema.

## Trust model

- The prompt carries facts only: PR title and description, linked issues, attached docs, intent, blast names and paths, per-file path / counts / role. Never hunk bodies.
- Every one of those strings is inside `wrapUntrusted` blocks ([`renderBriefUser`](../src/modules/brief/domain.ts)); the wrapper is injected into the service as a dependency because `domain.ts` stays pure. The system prompt tells the model that the wrapped content is data.
- Untrusted text is clipped before any regex runs on it.
- The model's answer is validated by `BriefDraft`, grounded against data already in hand, and clipped. A model-named file is never read from disk.
- A provider error message goes to the log only; the client gets the stable reason `llm_error` or `brief_timeout`.
- A stored row that no longer parses as `PrBrief` reads as "no brief" ([`BriefRepository.get`](../src/modules/brief/repository.ts)).

## Inputs through ports

`BriefService` receives a deps object ([`BriefDeps`](../src/modules/brief/ports.ts)); it never imports another module. The container wires each input to a public method of its service:

| Input | Wired to |
|---|---|
| intent (stored) | `intentService.get` |
| blast radius | `blastService.getBlast` |
| smart-diff roles | `smartDiffService.get` |
| linked issues | `intentService.linkedIssues` (same-repo issues, outbound GitHub) |
| attached docs | `projectContextService.resolveRepoDocs` (docs attached to any agent of the repo, read at the base branch) |
| diff hunks | `git.diff`, falling back to a diff rebuilt from `pr_files` |

## Tests

- [`test/brief-domain.test.ts`](../test/brief-domain.test.ts) — facts, budget order, prompt layout, grounding, clipping.
- [`test/brief-service.test.ts`](../test/brief-service.test.ts) — one call, single flight, failure keeps the old brief, missing inputs.
- [`test/brief.it.test.ts`](../test/brief.it.test.ts) — routes against Postgres, including the 429.
