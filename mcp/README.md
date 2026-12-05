# @devdigest/mcp — local DevDigest MCP server

A stdio [Model Context Protocol](https://modelcontextprotocol.io) server that lets an MCP client
(Claude Code, Cursor, MCP Inspector …) review pull requests with your DevDigest agents.

It is a **thin client of the local DevDigest API** (`http://127.0.0.1:3001`): it never touches the
database, GitHub or an LLM itself, and it refuses to start with a non-loopback API URL. All
business logic (running reviews, grounding findings, verdict, merge gate, convention extraction)
stays in `server/` and `reviewer-core/`.

## Tools

| Tool | Args | Returns |
|---|---|---|
| `list_agents` | `include_disabled?` | One line per agent: name, id, model. Call it first to get a valid agent. |
| `run_agent_on_pr` | `repo` (`"owner/name"`), `pr`, `agent` (name or id), `severity_min?`, `limit?`, `response_format?` | Starts **one paid review**, waits for it and returns verdict, score, merge gate and findings. The only write tool. |
| `get_findings` | `repo`, `pr`, `agent?`, `run_id?`, `severity_min?`, `limit?`, `response_format?` | Verdict and findings of an already finished run (latest by default). Never starts a run. |
| `get_conventions` | `repo`, `include_pending?`, `limit?`, `response_format?` | The repo's house conventions with evidence `path:lines`. Never runs an extraction. |
| `get_blast_radius` | `repo`, `pr` | Impact map from `GET /pulls/:id/blast` (the same map as the UI Blast card): per changed symbol its callers `file:line (caller)`, endpoints and crons, plus a degraded note with the reason when the repo index is incomplete. Read-only; never imports the PR. |

Shared args: `severity_min` = `CRITICAL` \| `WARNING` \| `SUGGESTION` (default `SUGGESTION`);
`limit` 1–50, default 20 (10 when `response_format = "detailed"`); `response_format` =
`concise` (one line per finding) \| `detailed` (adds rationale and suggested fix).

All arguments are flat scalars. Bad values come back as `isError` with the next step to take
(e.g. *"Agent "x" not found. Call list_agents to see valid agents."*), never as a bare protocol error.

### `run_agent_on_pr` flow

```mermaid
sequenceDiagram
  participant C as MCP client
  participant M as devdigest-mcp
  participant A as DevDigest API :3001
  C->>M: run_agent_on_pr(repo, pr, agent)
  M->>A: GET /agents (match id or exact name)
  M->>A: GET /pulls/resolve?repo&number
  alt pr_not_imported
    M->>A: POST /repos/:id/poll
    M->>A: GET /pulls/resolve (again)
  end
  M->>A: GET /pulls/:id/runs/active
  alt same agent already running (or parallel call in flight)
    Note over M: attach to that run_id (single-flight), no new paid run
  else
    M->>A: POST /pulls/:id/review {agentId}
  end
  loop every DEVDIGEST_MCP_POLL_MS until terminal or budget
    M->>A: GET /runs/:id
    M-->>C: notifications/progress (if progressToken)
  end
  alt done
    M-->>C: verdict · score · gate · findings
  else failed / cancelled
    M-->>C: isError + next step
  else budget spent or client cancelled
    M-->>C: run_id + "call get_findings later" (the run keeps going)
  end
```

## Setup

```bash
./scripts/dev.sh --mcp   # starts the stack and runs `npm ci` in mcp/ once
```

The repo's `.mcp.json` registers the server as `devdigest`:
`mcp/node_modules/.bin/tsx mcp/src/index.ts` with `TSX_TSCONFIG_PATH=mcp/tsconfig.json`
(required: it resolves the `@devdigest/shared` path alias). In Claude Code run `/mcp` and approve
`devdigest`; it should show 5 tools.

MCP Inspector, from `mcp/`: `npm run inspect` (or `pnpm inspect`). The same from the repo root:

```bash
TSX_TSCONFIG_PATH=mcp/tsconfig.json npx @modelcontextprotocol/inspector mcp/node_modules/.bin/tsx mcp/src/index.ts
```

### Environment

| Var | Default | Notes |
|---|---|---|
| `DEVDIGEST_API_URL` | `http://127.0.0.1:3001` | origin only; host must be loopback (`localhost`, `127.x`, `[::1]`); no credentials |
| `DEVDIGEST_MCP_WAIT_MS` | `110000` | how long `run_agent_on_pr` waits; clamped 10 000–600 000 |
| `DEVDIGEST_MCP_POLL_MS` | `2000` | run polling interval; clamped 500–10 000 |
| `DEVDIGEST_MCP_STRUCTURED` | off | `1` / `true`: `run_agent_on_pr` / `get_findings` also return the run as `structuredContent` (JSON tree in MCP Inspector) |

## Output size and untrusted text

- Responses are compact markdown. `structuredContent` only with `DEVDIGEST_MCP_STRUCTURED=1` (for
  MCP Inspector / scripts): JSON of verdict, score, gate, counts and the same findings the text
  lists, split `file` / `line` / `end_line`; its PR text is `safeText`-cleaned but NOT wrapped in
  `<untrusted>` (a `note` field says so), and LLM clients may forward both → off by default.
  No `outputSchema`: the SDK would reject the plain-text non-error results. Hard cap 12 000 characters
  (`src/format/budget.ts#MAX_CHARS`), target ≈ 3k tokens. Findings are sorted by severity, then
  confidence; tail findings are dropped with an "N more omitted" line; counts always show totals.
- Server `instructions` (≤ 500 chars) and tool metadata are token-budgeted by `test/metadata.test.ts`.
- Everything that comes from PR or repo content — finding titles, rationale, summaries, convention
  rules — and error text from the API or a run passes `safeText` (clip → NFKC → strip control,
  format and bidi characters → neutralize delimiters) and is wrapped in
  `<untrusted source="devdigest-findings | devdigest-conventions | devdigest-api-error | devdigest-run-error">`.
  URL credentials in echoed errors are redacted. The next-step sentence stays outside the block.

## Layout

```mermaid
flowchart LR
  index[index.ts<br/>composition root] --> server[server.ts + tools/*]
  index --> http[api/http-client.ts]
  server --> domain[domain/*<br/>args, agents, wait, errors]
  server --> format[format/*<br/>findings, conventions, untrusted, budget]
  server --> port[api/ports.ts<br/>DevDigestApi]
  http -. implements .-> port
  http --> api[(DevDigest API :3001)]
```

Boundaries are enforced by `.dependency-cruiser.cjs` (`npm run lint:arch`): `core-stays-pure`
(domain/format import no SDK, adapter, tools or config), `http-client-only-from-root`,
`sdk-only-at-the-edge`, `contracts-only-from-server` (only `@devdigest/shared`, never server
modules or reviewer-core) and `no-circular`. "Only `api/http-client.ts` calls `fetch`" is a grep
test in `test/metadata.test.ts`.

## Test

```bash
cd mcp
npm test            # hermetic: unit, protocol (InMemoryTransport), metadata budget, stdio smoke
npm run typecheck
npm run lint:arch
```

No CI workflow yet. Package conventions: [AGENTS.md](AGENTS.md); lessons: [INSIGHTS.md](INSIGHTS.md).
