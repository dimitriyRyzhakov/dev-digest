import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { agent, textOf } from './support.js';

/**
 * Launches the server exactly like .mcp.json does (repo root as cwd,
 * TSX_TSCONFIG_PATH=mcp/tsconfig.json, tsx mcp/src/index.ts) against a
 * node:http stub of the API on an ephemeral loopback port. Any stdout line
 * that is not a JSON-RPC message surfaces as a client transport error.
 */

const MCP_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(MCP_DIR, '..');

let api: Server;
let apiUrl: string;
const apiHits: string[] = [];

beforeAll(async () => {
  api = createServer((req, res) => {
    apiHits.push(`${req.method} ${req.url}`);
    if (req.method === 'GET' && req.url === '/agents') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify([agent()]));
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { code: 'not_found', message: 'Not found' } }));
  });
  await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', () => resolve()));
  apiUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => api.close(() => resolve()));
});

describe('stdio smoke', () => {
  it('answers initialize, tools/list and list_agents over stdio with JSON-RPC only on stdout', async () => {
    const transport = new StdioClientTransport({
      command: path.join(MCP_DIR, 'node_modules', '.bin', 'tsx'),
      args: ['mcp/src/index.ts'],
      cwd: REPO_ROOT,
      env: { ...getDefaultEnvironment(), TSX_TSCONFIG_PATH: 'mcp/tsconfig.json', DEVDIGEST_API_URL: apiUrl },
      stderr: 'pipe',
    });
    let stderr = '';
    transport.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    const client = new Client({ name: 'smoke', version: '0.0.0' });
    const transportErrors: Error[] = [];
    client.onerror = (err) => transportErrors.push(err);

    try {
      await client.connect(transport);
      expect(client.getServerVersion()?.name).toBe('devdigest');

      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name)).toContain('run_agent_on_pr');

      const result = await client.callTool({ name: 'list_agents', arguments: {} });
      expect(result.isError).toBeFalsy();
      expect(textOf(result)).toContain('- Security (id ');
      expect(apiHits).toContain('GET /agents');
    } finally {
      await client.close();
    }

    expect(transportErrors, `stderr:\n${stderr}`).toEqual([]);
  }, 30_000);
});
