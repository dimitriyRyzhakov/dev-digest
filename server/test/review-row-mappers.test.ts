import { describe, it, expect } from 'vitest';
import { FindingRecord, ReviewRecord } from '@devdigest/shared';
import {
  rowToFindingRecord,
  rowToReviewRecord,
  type ReviewRow,
} from '../src/modules/reviews/repository/review.repo.js';
import type { FindingRow } from '../src/db/rows.js';

const findingRow = (over: Partial<FindingRow> = {}): FindingRow => ({
  id: 'f1',
  reviewId: 'r1',
  file: 'src/a.ts',
  startLine: 1,
  endLine: 2,
  severity: 'CRITICAL',
  category: 'security',
  title: 'Hardcoded secret',
  rationale: 'why',
  suggestion: null,
  confidence: 0.9,
  kind: 'lethal_trifecta',
  trifectaComponents: ['untrusted_input', 'exfil_path'],
  acceptedAt: null,
  dismissedAt: null,
  ...over,
});

const reviewRow = (over: Partial<ReviewRow> = {}): ReviewRow => ({
  id: 'r1',
  workspaceId: 'w1',
  prId: 'p1',
  agentId: 'a1',
  runId: 'run1',
  kind: 'review',
  verdict: 'request_changes',
  summary: 's',
  score: 40,
  model: 'm',
  createdAt: new Date('2026-12-01T10:00:00Z'),
  ...over,
});

describe('rowToFindingRecord', () => {
  it('maps valid stored values to the contract unchanged', () => {
    const rec = rowToFindingRecord(findingRow());
    expect(FindingRecord.parse(rec)).toEqual(rec);
    expect(rec).toMatchObject({
      severity: 'CRITICAL',
      category: 'security',
      kind: 'lethal_trifecta',
      trifecta_components: ['untrusted_input', 'exfil_path'],
    });
  });

  it('degrades legacy / malformed enum and jsonb values instead of throwing', () => {
    const rec = rowToFindingRecord(
      findingRow({
        severity: 'BLOCKER',
        category: 'docs',
        kind: 'legacy_kind',
        trifectaComponents: ['not_a_component'],
      }),
    );
    expect(rec).toMatchObject({
      severity: 'SUGGESTION',
      category: 'style',
      kind: 'finding',
      trifecta_components: null,
    });
    expect(() => FindingRecord.parse(rec)).not.toThrow();
  });

  it('keeps a missing trifecta as null', () => {
    expect(rowToFindingRecord(findingRow({ trifectaComponents: null })).trifecta_components).toBeNull();
  });
});

describe('rowToReviewRecord', () => {
  it('maps a valid verdict and parses with the contract', () => {
    const rec = rowToReviewRecord(reviewRow(), [findingRow()], 'Security Reviewer');
    expect(rec.verdict).toBe('request_changes');
    expect(() => ReviewRecord.parse(rec)).not.toThrow();
  });

  it('degrades an unknown stored verdict to null', () => {
    const rec = rowToReviewRecord(reviewRow({ verdict: 'lgtm' }), [], null);
    expect(rec.verdict).toBeNull();
    expect(() => ReviewRecord.parse(rec)).not.toThrow();
  });
});
