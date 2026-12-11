// Covers: verify:l06 guard that server and client copies of the eval-pipeline contract are identical and exported.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)));

describe('eval-pipeline contract parity', () => {
  it('server and client copies are byte-identical and both barrels export it', () => {
    const server = read('../../src/vendor/shared/contracts/eval-pipeline.ts');
    const client = read('../../../client/src/vendor/shared/contracts/eval-pipeline.ts');
    // Expected: no drift between the two vendored copies.
    expect(server.equals(client)).toBe(true);
    // Expected: both barrels re-export the contract.
    expect(read('../../src/vendor/shared/index.ts').toString()).toMatch(/contracts\/eval-pipeline/);
    expect(read('../../../client/src/vendor/shared/index.ts').toString()).toMatch(/contracts\/eval-pipeline/);
  });
});
