# M4 — `get_blast_radius` tool (mcp)

Server half: [server/specs/M4-blast-radius.md](../../server/specs/M4-blast-radius.md).

## Goal
Replace the stub with a working tool: Claude Code asks for a PR's impact map and gets the same map
the UI card shows. No computation in mcp — the tool calls `GET /pulls/:id/blast` and formats the
answer.

## Scope
**In**
- `api/ports.ts`: `getBlast(prId, signal): Promise<BlastRadius>`.
- `api/http-client.ts`: path `/pulls/${idSegment(prId, 'PR id')}/blast`, body parsed with the
  `BlastRadius` contract.
- `tools/get-blast-radius.ts`:
  - args `{ repo, pr }` from `_args.ts`, validated in the handler via `domain/args.ts`;
  - `api.resolvePr(repo, pr)` → `api.getBlast(pr_id)` → compact markdown via `format/*`:
    summary line; degraded note with the reason; per symbol `name` → callers
    `file:line (caller)`, endpoints, crons;
  - paths and names are repo content → `safeText` + `wrapUntrusted`; 12k-char budget.
- Annotations: `readOnlyHint: true, idempotentHint: true, openWorldHint: false`.
- Always registered: drop the `DEVDIGEST_MCP_BLAST_RADIUS` flag and the "not available yet"
  title / text; mention the tool in the server `INSTRUCTIONS`.
- Errors through `guard` → `toToolError`: unknown PR → "PR not found … import it in DevDigest or
  check the number"; API down → the existing catalog entry.

**Out**
- `structuredContent` for blast (text only). Any local computation.

## Acceptance criteria
- Description of 3–4 sentences with a "Use / Call when…" and a "Returns…" sentence; passes
  `test/metadata.test.ts`, incl. the token budget over the 5-tool catalog.
- For the demo PR the output lists the same symbols, callers and endpoints as the UI card.
- Tests with `FakeApi`: happy path, degraded note, no callers, unknown PR, bad args;
  `server.test.ts` default catalog = 5 tools; config test for the removed flag updated.
- `npm test`, `npm run typecheck`, `npm run lint:arch` green — run by the main session (agent
  guards don't cover `mcp/`, see root INSIGHTS).
