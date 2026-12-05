# mcp — insights

Append-only. Written via the `engineering-insights` skill (.claude/skills/engineering-insights). One insight per bullet.
Format: `- YYYY-MM-DD — <context/trigger> → <what to do instead> (evidence: path#symbol | command)`
Never edit or delete entries; correct with a new dated `supersedes …` entry.

## What Works
<!-- approaches and solutions that worked here -->
- 2026-12-02 — Checking that a new `.dependency-cruiser.cjs` rule really fires → add a throwaway `src/domain/probe.ts` importing the SDK and `../../../reviewer-core/src/prompt.js`, run `npm run lint:arch` (expect `sdk-only-at-the-edge`, `core-stays-pure`, `contracts-only-from-server`), then delete the probe (evidence: mcp/.dependency-cruiser.cjs)
- 2026-12-02 — Proving "stdout carries only JSON-RPC" for the real `.mcp.json` launch → spawn it with SDK `StdioClientTransport` (`cwd` = repo root, `env: { ...getDefaultEnvironment(), TSX_TSCONFIG_PATH }`, `stderr: 'pipe'`) and assert `client.onerror` collected nothing: any non-JSON stdout line surfaces there as a parse error (evidence: mcp/test/stdio.smoke.test.ts)

## What Doesn't Work
<!-- dead ends and antipatterns, with why — the most valuable section -->
- 2026-12-02 — tsconfig `paths` `"zod": ["./node_modules/zod"]` (the reviewer-core pattern) broke typecheck as soon as the MCP SDK was used: TS took zod's package `types` (`index.d.cts`) while the SDK's `zod/v3` types load the ESM `.d.ts`, giving TS2589 and "ZodDefault is not assignable to AnySchema" in `registerTool` → map to the ESM declaration files: `"zod": ["./node_modules/zod/index.d.ts"]`, `"zod/*": ["./node_modules/zod/*/index.d.ts", "./node_modules/zod/*"]` (evidence: mcp/tsconfig.json#paths)

## Codebase Patterns
<!-- conventions and architecture decisions, with the reason -->
- 2026-12-02 — `ApiError` / `ApiUnavailableError` live in `src/domain/errors.ts`, not in the HTTP adapter, so `toToolError` and domain code map them without importing `api/http-client.ts` (forbidden by `core-stays-pure`); the adapter imports them inward (evidence: mcp/src/domain/errors.ts#toToolError)

## Tool & Library Notes
<!-- dependency / CLI quirks -->
- 2026-12-02 — `@modelcontextprotocol/sdk` pinned to 1.32.2 (latest 1.x; deps + peer `zod: ^3.25 || ^4.0`) → `registerTool(name, { title, description, inputSchema: <zod 3 raw shape from 'zod' 3.25.76>, annotations }, (args, extra) => …)` works and types `args` from the shape output (defaults applied); the listed schema is draft-07 JSON Schema with `additionalProperties: false` (evidence: npm view @modelcontextprotocol/sdk@1.32.2 dependencies; spike over InMemoryTransport)
- 2026-12-02 — SDK 1.32.2 handler facts → cancel = `extra.signal` (AbortSignal); progress token = `extra._meta?.progressToken` (set only when the client passes `onprogress` to `callTool`); send progress with `extra.sendNotification({ method: 'notifications/progress', params: { progressToken, progress, total, message } })`; tests use `InMemoryTransport.createLinkedPair()` from `@modelcontextprotocol/sdk/inMemory.js` + `Client` from `@modelcontextprotocol/sdk/client/index.js` (`client.getInstructions()` reads the server instructions) (evidence: node_modules/@modelcontextprotocol/sdk/dist/esm/shared/protocol.d.ts#RequestHandlerExtra)
- 2026-12-02 — Arguments that fail the input schema do NOT surface as a JSON-RPC error in SDK 1.32.2: `callTool` resolves `{ isError: true, content: [{ text: 'MCP error -32602: Input validation error: …' }] }` without a next step → keep `repo`/`pr`/`run_id` loose in the schema and validate in the handler with `domain/args.ts` (evidence: mcp/src/domain/args.ts#parseRepo)
- 2026-12-02 — Launching `mcp/node_modules/.bin/tsx mcp/src/index.ts` from the repo root fails with `ERR_MODULE_NOT_FOUND '@devdigest/shared'` unless `TSX_TSCONFIG_PATH=mcp/tsconfig.json` is set; with it tsx honours the paths at runtime, shared contracts share mcp's zod instance (`RunSummary instanceof z.ZodObject` true even with server/node_modules/zod present) and stdout carries only JSON-RPC (evidence: printf initialize JSON | TSX_TSCONFIG_PATH=mcp/tsconfig.json mcp/node_modules/.bin/tsx mcp/src/index.ts)
- 2026-12-02 — Declaring `outputSchema` on a tool makes SDK 1.32.2 `validateToolOutput` throw "has an output schema but no structured content" for EVERY non-`isError` result, so the plain-text paths of run_agent_on_pr/get_findings (wait budget spent, run still running, no finished run) would break → return `structuredContent` without `outputSchema` (allowed by the spec; MCP Inspector still renders it as a JSON tree) and gate it behind `DEVDIGEST_MCP_STRUCTURED=1` so LLM clients keep text-only, `<untrusted>`-wrapped output (evidence: node_modules/@modelcontextprotocol/sdk/dist/esm/server/mcp.js#validateToolOutput, mcp/src/tools/_runs.ts#renderFinishedRun)
- 2026-12-02 — `McpServer` with zero registered tools answers `tools/list` with `-32601 Method not found` (the tools capability is advertised only after the first `registerTool`) → expected for the scaffold, not a wiring bug (evidence: mcp/src/index.ts)

## Recurring Errors & Fixes
<!-- error message → fix -->
- 2026-12-02 — `TS1161 Unterminated regular expression literal` after writing ` `/` ` into a regex via the Edit tool (it stored the raw char, a JS line terminator) → in regexes use `\p{Zl}\p{Zp}` with the `u` flag, in tests build them with `String.fromCharCode(0x2028)` (evidence: mcp/src/format/untrusted.ts#CONTROL_RE)

## Session Notes
<!-- ### YYYY-MM-DD + 1–3 bullets: what was done, what was decided -->
### 2026-12-02
- Slice B of the mcp-server plan: npm scaffold (SDK 1.32.2, zod 3.25.76, tsx 4.23.15 as a runtime dependency for `.mcp.json`), loopback-only `config.ts`, zero-tool stdio `index.ts`, depcruise boundaries, pure `domain/*` + `format/*` with unit tests.
- No fallback to the low-level `Server.setRequestHandler` API was needed; `npm install` warns that esbuild postinstall scripts are not allowed (npm 11 `allowScripts`), tsx still runs.

## Open Questions
<!-- still unclear; move out once answered -->
