// Covers: verify:l06 guard that the eval-pipeline spec file exists and carries its id.
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SPEC = fileURLToPath(new URL('../../../specs/eval-pipeline.md', import.meta.url));

describe('eval-pipeline spec presence', () => {
  it('spec file exists and contains its spec id', () => {
    // Expected: the spec exists at repo-root specs/ and is tagged with its id.
    expect(existsSync(SPEC)).toBe(true);
    expect(readFileSync(SPEC, 'utf8')).toContain('SPEC-2026-12-10-eval-pipeline');
  });
});
