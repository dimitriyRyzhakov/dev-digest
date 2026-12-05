import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { getEncoding } from 'js-tiktoken';
import { beforeAll, describe, expect, it } from 'vitest';
import { INSTRUCTIONS } from '../src/server.js';
import { FakeApi, connect } from './support.js';

/**
 * Startup cost and shape of the MCP surface. Every client loads instructions
 * + tool metadata into context on connect, so growth must be deliberate.
 */

const enc = getEncoding('cl100k_base');
const tokens = (text: string) => enc.encode(text).length;

type Tool = Awaited<ReturnType<Awaited<ReturnType<typeof connect>>['listTools']>>['tools'][number];
let tools: Tool[] = [];

beforeAll(async () => {
  const client = await connect(new FakeApi());
  tools = (await client.listTools()).tools;
});

/** Sentences end with . ! ? followed by whitespace or the end (so "file:line" or "e.g" mid-word don't split). */
function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

describe('metadata budget', () => {
  it('instructions ≤ 150 tokens and ≤ 500 chars', () => {
    expect(INSTRUCTIONS.length).toBeLessThanOrEqual(500);
    expect(tokens(INSTRUCTIONS)).toBeLessThanOrEqual(150);
  });

  it('tool names + titles + descriptions + input schemas ≤ 1,500 tokens', () => {
    const total = tools.reduce(
      (sum, t) =>
        sum + tokens(t.name) + tokens(t.title ?? '') + tokens(t.description ?? '') + tokens(JSON.stringify(t.inputSchema)),
      0,
    );
    expect(total).toBeLessThanOrEqual(1_500);
  });
});

describe('description lint', () => {
  it('has the 5 default tools to lint', () => {
    expect(tools).toHaveLength(5);
  });

  it.each(['list_agents', 'run_agent_on_pr', 'get_findings', 'get_conventions', 'get_blast_radius'])('%s', (name) => {
    const description = tools.find((t) => t.name === name)?.description ?? '';
    const parts = sentences(description);
    expect(parts.length).toBeGreaterThanOrEqual(3);
    expect(parts.length).toBeLessThanOrEqual(4);
    expect(description.length).toBeLessThanOrEqual(600);
    expect(parts.some((s) => /^(Use|Call)\b/.test(s))).toBe(true);
    expect(parts.some((s) => s.startsWith('Returns '))).toBe(true);
    expect(description).not.toMatch(/e\.g\.|example/i);
  });
});

describe('flat args', () => {
  it('every input property is a scalar or enum', () => {
    for (const tool of tools) {
      const props = (tool.inputSchema.properties ?? {}) as Record<string, { type?: string | string[] }>;
      for (const [key, schema] of Object.entries(props)) {
        const types = Array.isArray(schema.type) ? schema.type : [schema.type];
        for (const type of types) {
          expect(['string', 'number', 'integer', 'boolean'], `${tool.name}.${key}`).toContain(type);
        }
      }
    }
  });
});

describe('single fetch', () => {
  function listTs(dir: string): string[] {
    return readdirSync(dir).flatMap((entry) => {
      const full = path.join(dir, entry);
      if (statSync(full).isDirectory()) return listTs(full);
      return full.endsWith('.ts') ? [full] : [];
    });
  }

  it('only src/api/http-client.ts references fetch', () => {
    const src = path.resolve(__dirname, '../src');
    const offenders = listTs(src)
      .filter((file) => /\bfetch\s*\(/.test(readFileSync(file, 'utf8')))
      .map((file) => path.relative(src, file));
    expect(offenders.filter((f) => f !== path.join('api', 'http-client.ts'))).toEqual([]);
  });
});
