# `@devdigest/web` — the studio (Next.js 15)

The DevDigest UI: import repos, browse pull requests, run and read AI reviews,
and author agents. App Router + React Server/Client components, data via
**TanStack Query** hooks over the Fastify API. (This is the starter surface;
later milestones add the Skills, Memory, Eval, Blast/Brief, multi-agent, CI, and
dashboard screens.)

- **Stack:** Next.js 15 (App Router), React 19, TanStack Query, `next-intl`
  (messages in `messages/<locale>/*.json`), `recharts`, `mermaid`,
  `react-markdown`. UI primitives are vendored under `src/vendor/ui`
  (`@devdigest/ui`) and shared Zod contracts under `src/vendor/shared`
  (`@devdigest/shared`).
- **API base:** `NEXT_PUBLIC_API_BASE` (default `http://localhost:3001`), used by
  `src/lib/api.ts`. Every data hook lives in `src/lib/hooks/*`.
- **Run:** `pnpm dev` (`:3000`). **Test:** `pnpm test` (vitest + jsdom, fetch
  mocked — no API needed). **Typecheck:** `pnpm typecheck`.

## UI route map

Routes (`src/app/**/page.tsx`) and the API surface each leans on (via
`src/lib/hooks/*` → `src/lib/api.ts`):

```mermaid
flowchart TD
  ROOT["/"] -->|"useRepos → GET /repos"| PULLS["/repos/:repoId/pulls<br/>PR list"]
  ONB["/onboarding<br/>add repo"] -->|"POST /repos"| API[("Fastify API")]
  PULLS --> PR["/pulls/:number<br/>review detail<br/>(overview · diff · findings)"]
  TOUR["/repos/:repoId/onboarding<br/>onboarding tour"] -->|"GET /repos/:id/onboarding<br/>POST /repos/:id/onboarding/generate"| API

  AGENTS["/agents"] --> AGENT["/agents/:id<br/>editor (config · … · skills)"]
  SKILLS["/skills<br/>Skills Lab grid"] --> SKILL["/skills/:id · /skills/new · /skills/import<br/>list + inline editor / import"]
  AGENT -.->|"?tab=skills<br/>link · order · enable"| SKILLS
  SETTINGS["/settings/:section<br/>API keys · models"]

  PULLS -->|"GET /repos/:id/pulls · /repos/:id/index-state"| API
  PR -->|"GET /pulls/:id · /reviews · /pulls/:id/comments<br/>GET /pulls/:id/blast · /pulls/:id/history<br/>POST /pulls/:id/review · /findings/:id/(accept|dismiss)"| API
  AGENTS -->|"/agents · /agents/:id"| API
  AGENT -->|"GET · POST /agents/:id/skills"| API
  SKILLS -->|"/skills · /skills/:id · POST /skills/import/preview"| API
  SETTINGS -->|"/settings · /providers"| API
```

The agent editor's Skills tab (`/agents/:id?tab=skills`) links workspace skills to the agent,
orders them (drag or Alt+↑/↓) and toggles them; order = order of the skill blocks in the system
prompt. The run trace's Prompt assembly lists each skill sent with its version and tokens.

## Intent card and trace (M3)

- **Overview.** `OverviewTab` loads `usePrIntent(prId)` (`GET /pulls/:id/intent`, key
  `reviewKeys.intent`) and, once the first load settles, renders `IntentCard` above the PR
  description. The card shows the quoted summary, in-scope and out-of-scope lists, risk-area chips
  and a footer (confidence badge with value, breaking badge, source chips, unresolved refs, model
  and cost). Low confidence adds a hint banner above the summary; with no intent it shows "Intent
  is derived when a review runs". A "Recalculate" button at the bottom (also in the empty state)
  calls `useRecalculateIntent` (`POST /pulls/:id/intent/recalculate`), which writes the new intent
  into `reviewKeys.intent` and refetches the PR detail; it is disabled while pending, and errors
  toast through the global mutation handler. All text is rendered as plain text and unresolved refs are never
  links. `FindingsTab` calls `usePrRunsRefresh().intent()` when runs settle, so the card updates
  after a review. Code: `src/app/repos/[repoId]/pulls/[number]/_components/IntentCard/`.
- **Trace drawer.** `RunTraceDrawer` shows an "Intent" configuration row (`category · level ·
  cached|fresh`) when the trace has `intent`, a "Specs read" row, and a "PR intent — derived
  (dynamic)" prompt block from `prompt_assembly.intent`. Legacy traces without intent render as
  before.
- **Settings → Models.** The `review_intent` feature ("PR Review · Intent") defaults to
  `openrouter` / `deepseek/deepseek-v4-flash` (`src/lib/feature-models.ts`, mirrored in the
  `platform.ts` contract).

Spec: [specs/M3-intent-layer.md](specs/M3-intent-layer.md).

## Smart Diff in Files changed (M3)

The Files changed tab groups files by role (core, tests, wiring, docs, boilerplate) from
`GET /pulls/:id/smart-diff` (`usePrSmartDiff`), with a Smart/Original toggle, and shows the latest
review findings inline. Details: [docs/smart-diff-files-changed.md](docs/smart-diff-files-changed.md).

## Project context (M5)

- **Page.** `/repos/:repoId/context` (sidebar item "Project Context", `src/vendor/ui/nav.ts`) lists the
  repo's scanned docs with a preview, "used by" counts and Refresh. Code:
  `src/app/repos/[repoId]/context/_components/ProjectContextView/`.
- **Context tabs.** `/agents/:id?tab=context` and the skill detail view have a Context tab built on the shared
  `src/components/project-docs-picker/` (tick, reorder by drag or up/down buttons, token totals, "via
  <skill>" rows). Without an active repo the tab asks for one; for a repo with no clone it offers the clone
  action (`NotClonedState`).
- **Preview.** `src/components/doc-markdown/` renders doc text as Markdown with raw HTML shown as text and
  images as text links; nothing remote loads.
- **Trace drawer.** A "Project context" row lists each doc as sent or skipped (tokens, truncated mark,
  skip reason); old traces show "none".
- **Data.** `src/lib/hooks/project-context.ts` (`projectContextKeys`, `useProjectDocs`,
  `useRefreshProjectDocs`, `useAgentContext`, `useSkillContext`, save mutations). It replaces the old
  `useContextFiles` / `useReindexContext` hooks.

Server side: [../server/docs/project-context.md](../server/docs/project-context.md).

## Onboarding tour (M5)

`/repos/:repoId/onboarding` (sidebar item "Onboarding Tour") shows the five-section tour with a table of
contents, collapsible section cards, banners for stale or failed generations, and a Generate / Regenerate
action. `useOnboardingTour` polls every 2 s while a generation runs. Model-written Mermaid is hidden when it
fails to render. Code: `src/app/repos/[repoId]/onboarding/_components/OnboardingTourView/`; hooks:
`src/lib/hooks/onboarding.ts`. Server side: [../server/docs/onboarding-tour.md](../server/docs/onboarding-tour.md).

## PR Brief on Overview (M5)

`OverviewTab` loads the stored brief with `usePrBrief(prId)` (`GET /pulls/:id/brief`, key
`reviewKeys.brief`) and renders, top to bottom: the `PrBriefCard` (header, the latest review's verdict
banner in its `children` slot, summary, model · cost · tokens), the Intent card with `BriefRiskList`
under a divider next to `BlastCard`, `ReviewFocusList`, then the PR description. Before the first
generation the card shows a Generate button; a refresh icon button regenerates.

| Piece | Behaviour |
|---|---|
| `useGenerateBrief(prId)` | `POST /pulls/:id/brief`; `onSuccess` writes the response into `reviewKeys.brief`, so the brief appears without a reload. |
| `useBriefGenerating(prId)` | `useIsMutating` on `reviewKeys.briefGenerate`; every Generate / refresh / Try again button of the PR is disabled while it is true. |
| Failure | `PrBriefCard` shows the reason inline (`role="alert"`) with Try again; the previous brief stays on screen. |
| Stale marker | "generated for commit `<short sha>`" when `brief.head_sha` differs from the PR's head SHA. |
| Missing inputs | one `brief.missing.<enum>` string per `missing_inputs` value. |
| `BriefFileRef` | a risk or focus reference: for a file of the PR it opens Files changed; for a blast-only file it links to GitHub at the head SHA (`githubBlobUrl`); without a repo name or head SHA it is plain text. |

Brief text is model output and renders as plain text only. Severity is shown by an icon and a text
label, never by colour alone. Strings: `messages/en/brief.json`.

**Silent mutation errors.** The global `MutationCache` in `src/lib/providers.tsx` toasts every mutation
error. A mutation whose component shows the failure inline opts out with
`meta: { [SILENT_ERROR_META]: true }` (`src/lib/query-meta.ts`); `useGenerateBrief` does.

**Deep link into Files changed.** A brief reference to a PR file calls `onOpenFile(file, line)`, and
`PrDetailView` sets `?tab=diff&file=<path>&line=<n>`. `file` and `line` are read only when `tab=diff`
(`diffFocus`), and switching tabs clears both (`tabPatch`). `DiffTab` passes the focus to `DiffViewer`:
`SmartDiffGroup` opens the group that holds the file, `FileCard` opens and scrolls the new-side line into
view (`src/components/diff-viewer/focus.ts`; scroll offset under the sticky header). A file that is not in
the diff shows "File not in this PR's diff" (`prReview.smartDiff.fileNotInDiff`).

Server side: [../server/docs/pr-brief.md](../server/docs/pr-brief.md). Spec:
[../specs/M5-2026-12-07-pr-brief.md](../specs/M5-2026-12-07-pr-brief.md).

## Blast radius on Overview (M4)

`OverviewTab` renders, top to bottom (the PR Brief section above describes the current order; the blast
parts below still apply):

1. The `VerdictBanner` of the latest review (`latestReview`, passed by `PrDetailView` as
   `runs[0]`). The row is omitted before the first review.
2. A grid with `IntentCard` and `BlastCard` (`repeat(auto-fit, minmax(min(420px, 100%), 1fr))`,
   each cell `minWidth: 0`). On a narrow container the cards stack, and a lone card takes the
   whole row.
3. The PR description.

Hooks (all in `src/lib/hooks/reviews.ts`, keys only via `reviewKeys`):

| Hook | Request | Key | Used by |
|---|---|---|---|
| `usePrBlast(prId)` | `GET /pulls/:id/blast` → `BlastRadius` | `reviewKeys.blast` (`["pr-blast", prId]`) | `BlastCard` |
| `usePrHistory(prId)` | `GET /pulls/:id/history` → `PrHistory` | `reviewKeys.history` (`["pr-history", prId]`) | `PriorPrs` |
| `usePrRunsRefresh(prId).blast()` | invalidates the blast key only | `reviewKeys.blast` | `BlastCard` Resync |
| `useResyncRepoIntel(repoId)` (`src/lib/hooks/repo-intel.ts`) | `POST /repos/:id/resync` | — | `BlastCard` Resync |

`useRefreshOnRunsSettled` also invalidates the blast and history keys when the PR's runs settle.

Components (`src/app/repos/[repoId]/pulls/[number]/_components/`):

| Component | Role |
|---|---|
| `BlastCard` | Header with 4 stats from the pure `blastStats` (symbols, callers, unique endpoints, unique crons) and a Tree / Graph toggle (Tree first). States: skeleton while loading, muted error text, "no downstream callers" line. When `degraded` is true it shows a `degraded.<reason>` badge and a Resync button; on success it refetches the blast. Data stays visible. |
| `BlastTree` | One collapsible row per `downstream` group in server (rank) order, the first one open. Callers render as `file:line` links to GitHub at the PR head (`githubBlobUrl`, `target="_blank"`, `rel="noopener noreferrer"`), or plain text without a repo name / head sha. The path is cut at the start so `:line` stays visible. Endpoint and cron chips are separate groups. One muted line lists changed symbols without callers (`symbolsWithoutCallers`). |
| `BlastGraph` | Pure SVG in three columns (symbol → callers → endpoints / crons) from the pure `layoutGraph`. Endpoint / cron edges start at the symbol and are dashed. Labels are truncated with the full text in `<title>`, and caller nodes show the caller name. Sizes in `BlastGraph/constants.ts` fit the half-width column at scale 1. |
| `PriorPrs` | Collapsible list with a count badge: `#N title`, `author · date · shared files`, `notes`. Hidden when the history is empty. |

All strings come from `messages/en/blast.json` (ICU plurals for counts). Symbol names, paths, PR
titles and notes are repo or author content and render as plain text only. Server side:
[server/docs/blast-radius.md](../server/docs/blast-radius.md). Spec:
[specs/M4-blast-radius.md](specs/M4-blast-radius.md).

Cross-cutting chrome lives in `src/components/app-shell` (nav, breadcrumbs,
`g`-then-key shortcuts). Pages are thin; feature logic sits in colocated
`_components/<Name>/` folders, each with its own `*.test.tsx`.

## Testing

Component/interaction tests (`*.test.tsx`) run under vitest + jsdom with `fetch`
mocked, so they need neither the API nor a browser. The real browser journeys
(client + API + seeded DB) are covered by the deterministic agent-browser suite
in [`../e2e`](../e2e/README.md) and the `e2e-web.yml` workflow. See
[`../TESTING.md`](../TESTING.md).
