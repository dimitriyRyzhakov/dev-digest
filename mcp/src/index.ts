#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createHttpApi } from './api/http-client.js';
import { loadConfig } from './config.js';
import { createServer } from './server.js';

/**
 * stdio bootstrap / composition root. stdout carries ONLY JSON-RPC frames
 * written by the SDK transport; every log line goes to stderr.
 */

function logError(message: string): void {
  process.stderr.write(`devdigest-mcp: ${message}\n`);
}

async function main(): Promise<void> {
  const config = loadConfig();
  const api = createHttpApi({ baseUrl: config.apiUrl });
  const server = createServer({ api, config });
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

process.on('uncaughtException', (err) => {
  logError(`uncaught: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
process.on('unhandledRejection', (err) => logError(`unhandled: ${err instanceof Error ? err.message : String(err)}`));

main().catch((err: unknown) => {
  logError(`failed to start: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
