# M4 — Blast radius (client)

Server half: [server/specs/M4-blast-radius.md](../../server/specs/M4-blast-radius.md).

## Goal
PR page → Overview: a **Blast radius** card under the Intent card that shows what the PR can
affect — changed symbols, their callers, and the endpoints and crons behind them.

## User flows
1. **Header.** Icon + `BLAST RADIUS` (muted caps). Stat row: `<> N symbols`, `↳ N callers`,
   `⊕ N endpoints`, `◷ N cron/jobs` (keys `stat.*`); counts come from a pure helper over the
   response. Right: Tree | Graph toggle (`view.tree` / `view.graph`), Tree by default.
2. **Tree view.** One collapsible row per `downstream` item, in server order (= rank order):
   chevron, `<> name()`, right-aligned `callerCount`. Expanded:
   - callers `↳ file:line`, each a link to `githubBlobUrl(repoFullName, headSha, file, line)`
     (new tab, `rel="noopener noreferrer"`), caller name muted on the right;
   - endpoint chips (blue, globe) and cron chips (amber, clock) as separate groups.
   First group expanded, the rest collapsed. Changed symbols without callers are listed in one
   muted line under the groups.
3. **Graph view.** Pure SVG, no new dependency: three columns changed symbol → callers →
   endpoints/crons, curved edges, truncated labels with a `title`, a legend; `graph.empty` when
   there are no edges; `aria-label` = `graph.ariaLabel`.
4. **Empty.** No downstream → `noDownstream` text with the symbol count, never a blank card.
5. **Degraded.** `degraded: true` → a warning badge with the reason label (new keys
   `degraded.<reason>`) next to the stats, and a **Resync** button → existing
   `useResyncRepoIntel(repoId)`; on success invalidate the blast query. Data, if any, still shows.
6. **Loading / error.** Skeleton line; error → muted `error` text, the card stays.
7. **Prior PRs touching these files.** Collapsible section with a count badge: `#N title`,
   `author · date`, `notes`, from `usePrHistory(prId)`; hidden when empty.

## Scope
**In**
- `BlastCard/` (+ `BlastTree/`, `BlastGraph/`, `PriorPrs/` as needed) under
  `app/repos/[repoId]/pulls/[number]/_components/`, component-folder convention.
- `OverviewTab` gets `repoId`, `repoFullName`, `headSha`; `PrDetailView` passes them.
- Hooks in `src/lib/hooks/reviews.ts`: `reviewKeys.blast(prId)`, `reviewKeys.history(prId)`,
  `usePrBlast(prId)`, `usePrHistory(prId)`; refetch when runs settle, like intent.
- All text from `messages/en/blast.json` (add `title`, `degraded.*`, `resync`, `prior.*`, `error`,
  `legend.*`).
- Contract copy update in `src/vendor/shared/contracts/brief.ts` (identical to server).

**Out**
- Editing blast data; graph zoom / pan; locales other than `en`.

## Acceptance criteria
- The card is on Overview with summary stats, per-symbol callers `file:line` and endpoint chips
  under them.
- A click on `file:line` opens that exact line on GitHub at the PR head SHA.
- The no-callers state and the degraded state (with its reason) are visible and distinct.
- Tree collapse / expand, Tree / Graph toggle, crons apart from endpoints, Prior PRs block, Resync
  button.
- No hard-coded UI strings, no raw fetch, no limits hard-coded in components.
- RTL tests: stats helper, tree expand / collapse, link href, empty, degraded + Resync click, graph
  renders nodes, Prior PRs hidden when empty.
- The page is loaded once in the browser (barrel runtime-import trap, see client INSIGHTS).
