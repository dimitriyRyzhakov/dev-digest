/**
 * M5 onboarding tour — `RepoIntelService.getEndpoints` facade wiring:
 * delegates to the repository with the limit, and degrades to `[]` when the
 * flag is off or the limit is not positive (no DB read).
 */
import { describe, it, expect } from 'vitest';
import { RepoIntelService } from '../src/modules/repo-intel/service.js';
import type { RepoIntelRepository } from '../src/modules/repo-intel/repository.js';
import type { Container } from '../src/platform/container.js';

function makeService(opts: { enabled: boolean }) {
  const calls: Array<{ repoId: string; limit: number }> = [];
  const repo = {
    getEndpointFiles: async (repoId: string, limit: number) => {
      calls.push({ repoId, limit });
      return [{ file: 'src/api/routes.ts', endpoints: ['GET /health', 'POST /users'] }];
    },
  } as unknown as RepoIntelRepository;
  const container = { db: {}, config: { repoIntelEnabled: opts.enabled } } as unknown as Container;
  const service = new RepoIntelService(container);
  (service as unknown as { repo: RepoIntelRepository }).repo = repo;
  return { service, calls };
}

describe('RepoIntelService.getEndpoints', () => {
  it('returns the repository rows and passes the limit through', async () => {
    const { service, calls } = makeService({ enabled: true });
    expect(await service.getEndpoints('r1', 40)).toEqual([
      { file: 'src/api/routes.ts', endpoints: ['GET /health', 'POST /users'] },
    ]);
    expect(calls).toEqual([{ repoId: 'r1', limit: 40 }]);
  });

  it('returns [] without a read when repo-intel is off', async () => {
    const { service, calls } = makeService({ enabled: false });
    expect(await service.getEndpoints('r1', 40)).toEqual([]);
    expect(calls).toEqual([]);
  });

  it('returns [] without a read for a non-positive limit', async () => {
    const { service, calls } = makeService({ enabled: true });
    expect(await service.getEndpoints('r1', 0)).toEqual([]);
    expect(calls).toEqual([]);
  });
});
