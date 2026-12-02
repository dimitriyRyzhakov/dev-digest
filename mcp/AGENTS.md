# mcp — @devdigest/mcp (`devdigest-mcp`)

Local stdio MCP server: lets an MCP client (Claude Code etc.) review a PR with a DevDigest agent and
read findings / conventions. Thin client of the local API on loopback. TS 5.9 · Zod 3 ·
`@modelcontextprotocol/sdk` (pinned exact) · Vitest 2.
Package manager: **npm** (package-lock.json) — not pnpm. No build: runs TS source with `tsx`.

## Commands
- `npm test` · `npm run typecheck` · `npm run lint:arch` (dependency-cruiser boundaries)
- Run by hand (repo root): `TSX_TSCONFIG_PATH=mcp/tsconfig.json mcp/node_modules/.bin/tsx mcp/src/index.ts`
- Install deps from the root: `./scripts/dev.sh --mcp`; registered for Claude Code in `/.mcp.json` (`devdigest`)
- Env: `DEVDIGEST_API_URL` (default `http://127.0.0.1:3001`, loopback only), `DEVDIGEST_MCP_WAIT_MS`
  (110000, clamped 10–600 s), `DEVDIGEST_MCP_POLL_MS` (2000), `DEVDIGEST_MCP_BLAST_RADIUS=1` (stub tool),
  `DEVDIGEST_MCP_STRUCTURED=1` (runs also as `structuredContent`)

## Map
- `src/index.ts` — stdio bootstrap / composition root (config → http client → `createServer`)
- `src/server.ts` — `createServer(deps)`: instructions + tool registration
- `src/tools/*` — one file per tool; `_args.ts` shared schema fragments, `_tool.ts` deps + `guard`
- `src/api/ports.ts` — `DevDigestApi` port · `src/api/http-client.ts` — the only `fetch`
- `src/domain/*` — arg parsing, agent matching, wait loop, error catalog (pure)
- `src/format/*` — compact markdown output, untrusted-text hygiene, 12k-char budget (pure)

## Hard rules
- stdout carries ONLY JSON-RPC: never `console.log`; logs → stderr.
- Calls only the local DevDigest API (loopback URL enforced in `config.ts`); never the DB, GitHub or an LLM.
- Boundaries (`npm run lint:arch`): `domain/` + `format/` stay pure (no SDK, no http-client, no tools);
  the SDK only in `tools/**`, `server.ts`, `index.ts`; from other packages only `@devdigest/shared` contracts.
- Every 2xx body is parsed with its `@devdigest/shared` contract; API changes → update the contract first.
- Input schemas: flat scalars; `repo`/`pr`/`run_id`/`agent` loose in the schema, validated in the handler
  (`domain/args.ts`) so errors carry a next step. Every handler goes through `guard` → `toToolError`.
- Text from PRs / repos (findings, conventions, run errors) → `safeText` + `wrapUntrusted`; clip before regex.
- `run_agent_on_pr` never cancels a run: on wait budget or client cancel it returns the run_id.
- Tool names, titles, descriptions and instructions are budgeted and linted by `test/metadata.test.ts`.

## Read when…
- Before any change → INSIGHTS.md · Tools, setup, diagrams → README.md
- Changing a tool's text → plan `.claude/work/mcp-server/plan.md` (per-tool spec + error catalog)

## Gotchas
- Without `TSX_TSCONFIG_PATH=mcp/tsconfig.json` a launch from the repo root fails on `@devdigest/shared`.
- Contracts are server source (`../server/src/vendor/shared`): run `npm run typecheck` here after contract changes.
