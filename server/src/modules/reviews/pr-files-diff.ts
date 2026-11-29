import type { UnifiedDiff } from '@devdigest/shared';
import { parseUnifiedDiff } from '../../adapters/git/diff-parser.js';
import type { ReviewRepository } from './repository.js';

/**
 * Reconstruct a UnifiedDiff from persisted pr_files patches. Kept apart from
 * diff-loader.ts (which takes a Container) so the container itself can use it
 * without an import cycle.
 */
export async function diffFromPrFiles(repo: Pick<ReviewRepository, 'getPrFiles'>, prId: string): Promise<UnifiedDiff> {
  const files = await repo.getPrFiles(prId);
  const parts: string[] = [];
  for (const f of files) {
    if (!f.patch) continue;
    parts.push(`diff --git a/${f.path} b/${f.path}`);
    parts.push(`--- a/${f.path}`);
    parts.push(`+++ b/${f.path}`);
    parts.push(f.patch);
  }
  return parseUnifiedDiff(parts.join('\n'));
}
