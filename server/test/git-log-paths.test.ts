import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, mkdir, writeFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SimpleGitClient } from '../src/adapters/git/simple-git.js';

/**
 * M4 — `SimpleGitClient.logPaths`: commits on the base branch that touched the
 * given files, with their file lists (prior PRs). The ref comes from the DB, so
 * option / range injection must be refused before git runs.
 */

const GIT = 'git';
const run = (cwd: string, ...args: string[]) =>
  execFileSync(GIT, args, { cwd, stdio: 'pipe', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } })
    .toString()
    .trim();

const CYRILLIC = 'docs/дока.md';
const ref = { owner: 'log', name: 'repo' };
let work: string;
let cloneDir: string;
let dest: string;
let client: SimpleGitClient;

async function commit(cwd: string, files: Record<string, string>, msg: string): Promise<void> {
  for (const [path, body] of Object.entries(files)) {
    await mkdir(join(cwd, path, '..'), { recursive: true });
    await writeFile(join(cwd, path), body);
  }
  run(cwd, 'add', '.');
  run(cwd, 'commit', '-q', '-m', msg);
}

beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), 'dd-git-logpaths-'));
  cloneDir = join(work, 'clones');
  const upstream = join(work, 'upstream');
  await mkdir(upstream);
  run(upstream, 'init', '-q', '-b', 'main');
  run(upstream, 'config', 'user.email', 't@example.com');
  run(upstream, 'config', 'user.name', 'Tess');
  await commit(upstream, { 'src/a.ts': 'a1\n', 'src/other.ts': 'o\n' }, 'init a (#1)');
  await commit(upstream, { 'src/b.ts': 'b1\n' }, 'add b (#2)');
  await commit(upstream, { 'src/a.ts': 'a2\n', 'src/b.ts': 'b2\n' }, 'touch both (#3)');
  await commit(upstream, { 'src/other.ts': 'o2\n' }, 'unrelated (#4)');
  await commit(upstream, { [CYRILLIC]: 'привіт\n' }, 'cyrillic doc (#5)');

  dest = join(cloneDir, 'log', 'repo');
  await mkdir(join(cloneDir, 'log'), { recursive: true });
  run(work, 'clone', '-q', upstream, dest);
  client = new SimpleGitClient(cloneDir);
});

afterAll(async () => {
  await rm(work, { recursive: true, force: true });
});

describe('SimpleGitClient.logPaths', () => {
  it('returns commits touching the paths, newest first, with their file lists', async () => {
    const out = await client.logPaths(ref, 'main', ['src/a.ts', 'src/b.ts'], 50);
    expect(out.map((c) => c.message)).toEqual(['touch both (#3)', 'add b (#2)', 'init a (#1)']);
    expect(out[0]!.files.sort()).toEqual(['src/a.ts', 'src/b.ts']);
    expect(out[1]!.files).toEqual(['src/b.ts']);
    expect(out[2]!.files).toEqual(['src/a.ts']);
    expect(out[0]!.author).toBe('Tess');
    expect(out[0]!.sha).toMatch(/^[0-9a-f]{40}$/);
    expect(Number.isNaN(Date.parse(out[0]!.date))).toBe(false);
  });

  it('respects the limit', async () => {
    const out = await client.logPaths(ref, 'main', ['src/a.ts', 'src/b.ts'], 2);
    expect(out).toHaveLength(2);
    expect(out[0]!.message).toBe('touch both (#3)');
  });

  it('round-trips a Cyrillic path unquoted', async () => {
    const out = await client.logPaths(ref, 'main', [CYRILLIC], 10);
    expect(out).toHaveLength(1);
    expect(out[0]!.files).toEqual([CYRILLIC]);
  });

  it.each(['--output=x', '-x', 'main..HEAD', 'ma in', 'main\n', 'a'.repeat(256), '', 'HEAD@{1}'])(
    'refuses ref %j without running git options',
    async (bad) => {
      const out = await client.logPaths(ref, bad, ['src/a.ts'], 10);
      expect(out).toEqual([]);
      await expect(access(join(dest, 'x'))).rejects.toThrow();
      await expect(access(join(cloneDir, 'x'))).rejects.toThrow();
    },
  );

  it('unknown ref → []', async () => {
    expect(await client.logPaths(ref, 'no-such-branch', ['src/a.ts'], 10)).toEqual([]);
  });

  it('empty paths → []', async () => {
    expect(await client.logPaths(ref, 'main', [], 10)).toEqual([]);
  });

  it('treats paths literally (no pathspec magic / globs)', async () => {
    expect(await client.logPaths(ref, 'main', ['src/*.ts'], 10)).toEqual([]);
  });
});
