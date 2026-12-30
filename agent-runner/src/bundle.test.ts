import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/**
 * The exported bundle must start in any target repository (Export to CI,
 * AC-31). Needs `pnpm build`; skipped when `dist/` is absent.
 */
const BUNDLE = path.resolve(__dirname, '../dist/index.js');

describe.skipIf(!existsSync(BUNDLE))('exported runner bundle', () => {
  let repo: string;

  afterEach(() => rmSync(repo, { recursive: true, force: true }));

  it.each([
    ['ES modules', '{"type":"module"}'],
    ['CommonJS', '{"type":"commonjs"}'],
    ['no package.json', null],
  ])('starts in a repository with %s', (_name, packageJson) => {
    repo = mkdtempSync(path.join(tmpdir(), 'devdigest-bundle-'));
    mkdirSync(path.join(repo, '.devdigest/runner'), { recursive: true });
    copyFileSync(BUNDLE, path.join(repo, '.devdigest/runner/index.mjs'));
    if (packageJson) writeFileSync(path.join(repo, 'package.json'), packageJson);

    const run = spawnSync(process.execPath, ['.devdigest/runner/index.mjs'], {
      cwd: repo,
      env: { PATH: process.env.PATH },
      encoding: 'utf8',
      timeout: 20_000,
    });

    // Its own error proves the code ran; exit 0 would mean "nothing reviewed".
    expect(run.stderr).toContain('[agent-runner] FAILED: Agent manifest directory not found');
    expect(run.status).toBe(1);
  });
});
