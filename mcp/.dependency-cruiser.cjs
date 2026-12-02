/**
 * Import boundaries of the DevDigest MCP server (mcp/).
 *
 * Layers (inner → outer):
 *   domain/, format/  — pure rules + text formatting; types from @devdigest/shared only
 *   api/              — DevDigestApi port (ports.ts) + its fetch adapter (http-client.ts)
 *   tools/, server.ts — MCP tool handlers and server wiring (the only SDK users, with index.ts)
 *   index.ts          — stdio bootstrap / composition root
 *
 * Run from mcp/:  npm run lint:arch
 * Paths resolve relative to mcp/, so shared contracts appear as `../server/src/vendor/shared/...`.
 * `fetch` is a global, invisible to depcruise; the single-fetch rule is a grep test (test/metadata.test.ts).
 */

const SDK = '(^|/)node_modules/@modelcontextprotocol/sdk/';

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'core-stays-pure',
      severity: 'error',
      comment:
        'domain/ and format/ are pure: they must not import the HTTP adapter, the MCP SDK, tool handlers ' +
        'or the server wiring. Take what you need as an injected function or a port type (api/ports.ts).',
      from: { path: '^src/(domain|format)/' },
      to: {
        path: [
          '^src/api/http-client\\.ts$',
          SDK,
          '^src/tools/',
          '^src/server\\.ts$',
          '^src/index\\.ts$',
          '^src/config\\.ts$',
        ],
      },
    },
    {
      name: 'http-client-only-from-root',
      severity: 'error',
      comment:
        'Only the composition root (src/index.ts) may import the fetch adapter src/api/http-client.ts. ' +
        'Tools and server wiring depend on the DevDigestApi port (api/ports.ts) and get the adapter injected.',
      from: { pathNot: ['^src/index\\.ts$', '^src/api/http-client\\.ts$'] },
      to: { path: '^src/api/http-client\\.ts$' },
    },
    {
      name: 'sdk-only-at-the-edge',
      severity: 'error',
      comment: '@modelcontextprotocol/sdk may be imported only by tools/**, server.ts and index.ts.',
      from: { pathNot: ['^src/tools/', '^src/server\\.ts$', '^src/index\\.ts$'] },
      to: { path: SDK },
    },
    {
      name: 'contracts-only-from-server',
      severity: 'error',
      comment:
        'mcp/ talks to the API over HTTP. From other packages it may import only the @devdigest/shared ' +
        'contracts (server/src/vendor/shared) — never server modules, db code or reviewer-core.',
      from: { path: '^src/' },
      to: { path: ['^\\.\\./server/src/(?!vendor/shared/)', '^\\.\\./reviewer-core/', '^\\.\\./client/'] },
    },
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'Circular imports blur layer boundaries.',
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)test/' },
    tsConfig: { fileName: 'tsconfig.json' },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      mainFields: ['module', 'main', 'types', 'typings'],
    },
  },
};
