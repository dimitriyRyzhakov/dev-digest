# client — insights

Append-only. Written via the `engineering-insights` skill (.claude/skills/engineering-insights). One insight per bullet.
Format: `- YYYY-MM-DD — <context/trigger> → <what to do instead> (evidence: path#symbol | command)`
Never edit or delete entries; correct with a new dated `supersedes …` entry.

## What Works
<!-- approaches and solutions that worked here -->
- 2026-11-25 — A long file path in a flex header pushed the line range and copy button out of view → wrap it in a span with `minWidth:0; flex:1; overflow:hidden; whiteSpace:nowrap; textOverflow:ellipsis; direction:rtl; textAlign:left` and put the text in `<bdi dir="ltr">`, so it is cut at the START and `file.ts:3-6` stays visible; keep the icon in a `flexShrink:0` span (evidence: client/src/app/repos/[repoId]/conventions/_components/ConventionCard/styles.ts#locationWrap)
- 2026-12-07 — RTL tests of a view that contains MermaidDiagram: mermaid cannot render in jsdom → `vi.mock("@/components/mermaid-diagram")` with a stub that renders the chart text and calls `onInvalid` for a marker string, so diagram-hidden / legend-hidden paths stay testable (evidence: client/src/app/repos/[repoId]/onboarding/_components/OnboardingTourView/OnboardingTourView.test.tsx)

## What Doesn't Work
<!-- dead ends and antipatterns, with why — the most valuable section -->
- 2026-11-24 — `pnpm build` in client/ while `pnpm dev` runs there (also `scripts/e2e.sh`, which starts a 2nd `next dev` in client/) → the running dev server loses its `.next/` and serves 404 for its own JS/CSS; stop dev first, or build a copy (`rsync -a --exclude node_modules --exclude .next client/ <tmp>/client/` + symlink `node_modules`) (evidence: client/AGENTS.md#Commands)
- 2026-12-02 — A hand-drawn SVG with a fixed wide viewBox + `maxWidth:100%` in the half-width PR Overview column (~460px) scaled down to ~0.6 and its labels became ~7px while tests stayed green → size the layout constants for the column (≤ ~430px total), render at scale 1 (`width`/`height` = layout, no `maxWidth`, parent `overflowX:auto`) and check the text size in the browser (evidence: client/src/app/repos/[repoId]/pulls/[number]/_components/BlastGraph/constants.ts#GRAPH)

## Codebase Patterns
<!-- conventions and architecture decisions, with the reason -->
- 2026-11-20 — Building per-severity UI (counters, filters, legends) → iterate `Severity.options` from `@devdigest/shared` (3 levels), take only colours from `SEV`; NEVER iterate `SEV` keys, because `@devdigest/ui` `Severity`/`SEV` also has `INFO`, which the contract lacks, and both packages export the name `Severity`, so alias one on import (evidence: client/src/vendor/ui/primitives/tokens.ts#SEV, client/src/vendor/shared/contracts/findings.ts#Severity)
- 2026-11-24 — A pure route helper (L1) needing a DTO/patch type that a hook defines → put the type in `src/lib/types.ts` (L0, derived from `@devdigest/shared`) and import it from both; NEVER `import type` from `@/lib/hooks/*` — eslint-plugin-boundaries sees all of `src/lib/**` as one element and won't flag it, only self-review does (evidence: client/src/lib/types.ts#AgentPatch)

- 2026-11-24 — Editing an entity (skill, agent) in a modal or side drawer was rejected by the user → follow the Agents screen: grid at `/<entity>`, then `/<entity>/:id` with the list on the left and the editor inline on the right; create/import are routes in the same frame (`/new`, `/import`), never popups (evidence: client/src/app/skills/_components/SkillsWorkspace, client/src/app/agents/[id]/_components/AgentDetailView)
- 2026-11-24 — Card text in a sidebar list spilled past the column although the text was `nowrap`+`ellipsis` → a grid track defaults to `min-width:auto`, so one long line widens the card; set `gridTemplateColumns: "minmax(0, 1fr)"` on the list and `minWidth: 0` on the card, then wrap/clamp the text (evidence: client/src/app/skills/_components/SkillsWorkspace/styles.ts#sidebarList)
- 2026-11-28 — Sticky elements on the PR page: the scroll container is AppFrame's `<main overflow:auto>` and `PrDetailHeader` is already `sticky top:0` with a variable height, so `top:0` slides under it → use `top: "var(--pr-header-h, 0px)"` and a zIndex below 5; the var is published on `<main>` by `PrDetailHeader/useStickyOffset` (ResizeObserver) (evidence: client/src/app/repos/[repoId]/pulls/[number]/_components/SmartDiffGroup/styles.ts#s.header)
- 2026-12-07 — Every mutation error is toasted by the global MutationCache in `providers.tsx`, so a component that also renders the error inline shows it twice → give that mutation `meta: { [SILENT_ERROR_META]: true }` (`src/lib/query-meta.ts`); tests with a bare QueryClient never show the double message, only the browser does (evidence: client/src/lib/hooks/reviews.ts#useGenerateBrief)

## Tool & Library Notes
<!-- dependency / CLI quirks -->
- 2026-11-24 — eslint-plugin-boundaries v5 ships no rule docs in its README and silently passes a mis-set element map → after editing `client/eslint.config.mjs`, prove each rule fires: `printf 'import { AppShell } from "@/components/app-shell";\n' | pnpm exec eslint --stdin --stdin-filename src/lib/probe.ts` must report `boundaries/element-types` (evidence: client/eslint.config.mjs)
- 2026-11-24 — `pnpm build` prints `Warning: Next.js inferred your workspace root, but it may not be correct` → harmless: repo has one lockfile per package (no workspace) by design; build still exits 0, don't chase it unless output tracing breaks (fix then: `outputFileTracingRoot` in next.config) (evidence: client/next.config.mjs, AGENTS.md#Packages)
- 2026-11-28 — RTL tests: `@testing-library/user-event` is NOT a client dependency (the react-testing-library skill assumes it) → use `fireEvent.click` from `@testing-library/react`, don't add the package for one test (evidence: client/package.json, client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/DiffTab.test.tsx)
- 2026-12-06 — react-markdown 9 without rehype-raw turns block-level raw HTML into a bare text node directly under the wrapper div, so RTL `getByText('<script>…')` finds nothing → assert escaped HTML with `container.textContent` plus `querySelector('script') === null` (evidence: client/src/components/doc-markdown/DocMarkdown.test.tsx)
- 2026-12-07 — Styling Mermaid 11 flowcharts to a design: classDef values are comma-separated (no font stacks) and edge-label text shares `nodeTextColor`, but classDef `rx:6px,ry:6px` does round rect nodes → put fonts/spacing/curve/colours in `mermaid.initialize` (themeVariables + a fixed client `themeCSS` for `.edgeLabel`), re-pass the full config every render (initialize resets to defaults), and remember LR charts with edge labels get ~2× wider (labels become dagre ranks) (evidence: client/src/app/repos/[repoId]/onboarding/_components/ArchitectureBody/constants.ts#DIAGRAM_LOOK, client/src/components/mermaid-diagram/helpers.ts#mermaidConfig)
- 2026-12-26 — `mutate(vars, { onSuccess })` callbacks do not fire once the calling component unmounts → keep a mutation that navigates on success in the parent that stays mounted, not in a closable panel (evidence: client/src/app/repos/[repoId]/pulls/[number]/_components/RunReviewDropdown/RunReviewDropdown.tsx#start)
- 2026-12-26 — A disabled React Query 5 query has `isLoading: false`, so "loading ? pending : empty" shows the empty text while the query waits → also test the reason it is disabled (evidence: client/src/components/run-trace-drawer/RunTraceDrawer.tsx#stillRunning)

## Recurring Errors & Fixes
<!-- error message → fix -->
- 2026-11-24 — Browser console on :3000 `Refused to apply style … layout.css … MIME type ('text/plain')` / `Refused to execute script … main-app.js` → dev server's `.next/` was clobbered by a build; kill the `next dev` (and its `pnpm dev` parent), `rm -rf .next && pnpm dev` (evidence: client/AGENTS.md#Commands)
- 2026-11-20 — Page 500 `Module not found: Can't resolve './contracts/findings.js'` after a runtime (non-type) import from `@devdigest/shared` while vitest + tsc were green → Next's webpack doesn't map the barrel's `.js` re-exports to `.ts`; import values from the contract file (`@devdigest/shared/contracts/findings`), keep barrel imports `import type`, and ALWAYS load the page once, since tests won't catch it (evidence: client/src/app/repos/[repoId]/pulls/[number]/_components/FindingsPanel/helpers.ts#SEVERITY_LEVELS)
- 2026-11-20 — Warning `Updating a style property during rerender (borderColor) when a conflicting property is set (borderLeftColor)` in FindingsPanel tests or console → it is pre-existing in `FindingCard` `s.card`, firing whenever `focused` flips (`borderColor` is itself a shorthand); not caused by new toolbar code, so don't chase it there (evidence: client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/styles.ts#s.card)
- 2026-11-29 — PR page crashed `(0, _helpers__WEBPACK_IMPORTED_MODULE_N__.groupSummary) is not a function` after a commit moved the export from `DiffTab/helpers` to the `SmartDiffGroup` barrel, while source already imported it from the new place → a `next dev` started before the move kept a stale module graph; check the error's module name against the source import first, then kill the dev server, `rm -rf .next && pnpm dev` — no code change needed (evidence: client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/DiffTab.tsx#groupSummary)

## Session Notes
<!-- ### YYYY-MM-DD + 1–3 bullets: what was done, what was decided -->
### 2026-11-20
- Wrote spec `client/specs/M1-severity-filter.md` (per-run severity counters + single-select filter in `FindingsPanel`). Decided with user: hide levels with 0 findings (screenshot over text); counters count after Hide low confidence.
- Implemented it: `SeverityCounters` component + `countBySeverity`/`applyConfidence`/`visibleFindings(…, severity)` in FindingsPanel helpers; verified in the browser on a seeded PR (filter, switch, clear, no network on click).

## Open Questions
<!-- still unclear; move out once answered -->
