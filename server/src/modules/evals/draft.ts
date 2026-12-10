import type { AgentEvalCaseDraft, EvalExpectationKind } from '@devdigest/shared';
import { EVAL_NAME_FALLBACK, EVAL_NAME_SLUG_MAX } from './constants.js';

export interface DraftFinding {
  id: string;
  file: string;
  startLine: number;
  endLine: number;
  title: string;
  severity: string;
  category: string;
  acceptedAt: Date | null;
  dismissedAt: Date | null;
}

export interface DraftReview {
  agentId: string | null;
}

export interface DraftPr {
  title: string;
  body: string | null;
}

export interface DraftPrFile {
  path: string;
  patch: string | null;
}

export type DraftResult = AgentEvalCaseDraft | { error: 'no_patch' | 'untriaged' };

export function slugify(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, EVAL_NAME_SLUG_MAX)
    .replace(/-+$/g, '');
  return slug || EVAL_NAME_FALLBACK;
}

/** Kind comes from the later of accepted_at / dismissed_at. */
function draftKind(f: DraftFinding): EvalExpectationKind | null {
  if (f.acceptedAt && f.dismissedAt) {
    return f.dismissedAt.getTime() > f.acceptedAt.getTime() ? 'must_not_flag' : 'must_find';
  }
  if (f.acceptedAt) return 'must_find';
  if (f.dismissedAt) return 'must_not_flag';
  return null;
}

export function rebuildDiff(prFiles: DraftPrFile[]): string {
  return prFiles
    .filter((f) => f.patch)
    .map((f) => `diff --git a/${f.path} b/${f.path}\n--- a/${f.path}\n+++ b/${f.path}\n${f.patch}`)
    .join('\n');
}

export function buildDraft(args: {
  finding: DraftFinding;
  review: DraftReview;
  pr: DraftPr;
  prFiles: DraftPrFile[];
}): DraftResult {
  const { finding, review, pr, prFiles } = args;
  const kind = draftKind(finding);
  if (!kind) return { error: 'untriaged' };

  const cited = prFiles.find((f) => f.path === finding.file);
  if (!cited?.patch) return { error: 'no_patch' };

  return {
    ...(review.agentId ? { agent_id: review.agentId } : {}),
    name: slugify(finding.title),
    input_diff: rebuildDiff(prFiles),
    input_meta: { title: pr.title, body: pr.body ?? null },
    expectations: [
      {
        kind,
        file: finding.file,
        start_line: finding.startLine,
        end_line: finding.endLine,
        title: finding.title,
        severity: finding.severity,
        category: finding.category,
      },
    ],
    source_finding_id: finding.id,
  };
}
