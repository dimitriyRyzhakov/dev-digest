import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import {
  FindingCategory,
  FindingKind,
  Severity,
  TrifectaComponent,
  Verdict,
  type Finding,
  type FindingRecord,
  type ReviewRecord,
} from '@devdigest/shared';
import type { FindingRow, PullRow } from '../../../db/rows.js';

export type ReviewRow = typeof t.reviews.$inferSelect;

// Stored text / jsonb columns are parsed at the repository edge. A legacy or
// malformed value degrades to a safe default instead of failing the whole read.
const StoredSeverity = Severity.catch('SUGGESTION');
const StoredCategory = FindingCategory.catch('style');
const StoredKind = FindingKind.catch('finding');
const StoredVerdict = Verdict.nullable().catch(null);
const StoredTrifecta = z.array(TrifectaComponent).nullable().catch(null);

// ---- reviews + findings ---------------------------------------------------

export async function insertReview(
  db: Db,
  values: {
    workspaceId: string;
    prId: string;
    agentId: string | null;
    runId: string | null;
    kind: 'summary' | 'review';
    verdict: string | null;
    summary: string | null;
    score: number | null;
    model: string | null;
  },
): Promise<ReviewRow> {
  const [row] = await db.insert(t.reviews).values(values).returning();
  return row!;
}

export async function insertFindings(
  db: Db,
  reviewId: string,
  findings: Finding[],
): Promise<FindingRow[]> {
  if (findings.length === 0) return [];
  const rows = await db
    .insert(t.findings)
    .values(
      findings.map((f) => ({
        reviewId,
        file: f.file,
        startLine: f.start_line,
        endLine: f.end_line,
        severity: f.severity,
        category: f.category,
        title: f.title,
        rationale: f.rationale,
        suggestion: f.suggestion ?? null,
        confidence: f.confidence,
        kind: f.kind ?? 'finding',
        trifectaComponents: f.trifecta_components ?? null,
      })),
    )
    .returning();
  return rows;
}

/** Reviews for a PR (newest first), each with its findings. */
export async function reviewsForPull(
  db: Db,
  prId: string,
): Promise<{ review: ReviewRow; findings: FindingRow[] }[]> {
  const reviews = await db
    .select()
    .from(t.reviews)
    .where(eq(t.reviews.prId, prId))
    .orderBy(desc(t.reviews.createdAt));
  if (reviews.length === 0) return [];
  const ids = reviews.map((r) => r.id);
  const findings = await db.select().from(t.findings).where(inArray(t.findings.reviewId, ids));
  return reviews.map((review) => ({
    review,
    findings: findings.filter((f) => f.reviewId === review.id),
  }));
}

/**
 * The review (kind 'review') a run produced, with its findings, as the
 * `ReviewRecord` contract. Not workspace-scoped — callers check the run first.
 */
export async function reviewForRun(db: Db, runId: string): Promise<ReviewRecord | undefined> {
  const [row] = await db
    .select({ review: t.reviews, agentName: t.agents.name })
    .from(t.reviews)
    .leftJoin(t.agents, eq(t.agents.id, t.reviews.agentId))
    .where(and(eq(t.reviews.runId, runId), eq(t.reviews.kind, 'review')))
    .orderBy(desc(t.reviews.createdAt))
    .limit(1);
  if (!row) return undefined;
  const findings = await db
    .select()
    .from(t.findings)
    .where(eq(t.findings.reviewId, row.review.id));
  return rowToReviewRecord(row.review, findings, row.agentName);
}

/** Maps a `findings` row to the `FindingRecord` contract. */
export function rowToFindingRecord(row: FindingRow): FindingRecord {
  return {
    id: row.id,
    severity: StoredSeverity.parse(row.severity),
    category: StoredCategory.parse(row.category),
    title: row.title,
    file: row.file,
    start_line: row.startLine,
    end_line: row.endLine,
    rationale: row.rationale,
    suggestion: row.suggestion ?? null,
    confidence: row.confidence,
    kind: StoredKind.parse(row.kind),
    trifecta_components: StoredTrifecta.parse(row.trifectaComponents ?? null),
    evidence: null,
    review_id: row.reviewId,
    accepted_at: row.acceptedAt?.toISOString() ?? null,
    dismissed_at: row.dismissedAt?.toISOString() ?? null,
  };
}

/** Maps a `reviews` row + its findings to the `ReviewRecord` contract. */
export function rowToReviewRecord(
  review: ReviewRow,
  findings: FindingRow[],
  agentName: string | null,
): ReviewRecord {
  return {
    id: review.id,
    pr_id: review.prId,
    agent_id: review.agentId,
    run_id: review.runId,
    agent_name: agentName ?? null,
    kind: review.kind,
    verdict: StoredVerdict.parse(review.verdict ?? null),
    summary: review.summary,
    score: review.score,
    model: review.model,
    created_at: review.createdAt.toISOString(),
    findings: findings.map(rowToFindingRecord),
  };
}

export async function getReview(db: Db, reviewId: string): Promise<ReviewRow | undefined> {
  const [row] = await db.select().from(t.reviews).where(eq(t.reviews.id, reviewId));
  return row;
}

/** Delete a whole review (one agent's run) + its findings (cascade), scoped
 *  to the workspace. Returns false if not found in the workspace. */
export async function deleteReview(
  db: Db,
  workspaceId: string,
  reviewId: string,
): Promise<boolean> {
  const rows = await db
    .delete(t.reviews)
    .where(and(eq(t.reviews.workspaceId, workspaceId), eq(t.reviews.id, reviewId)))
    .returning({ id: t.reviews.id });
  return rows.length > 0;
}

// ---- finding actions ------------------------------------------------------

export async function getFinding(db: Db, findingId: string): Promise<FindingRow | undefined> {
  const [row] = await db.select().from(t.findings).where(eq(t.findings.id, findingId));
  return row;
}

/** Resolve workspace_id + pr_id for a finding (via review → pr). */
export async function findingContext(
  db: Db,
  findingId: string,
): Promise<{ finding: FindingRow; review: ReviewRow; pull: PullRow } | undefined> {
  const finding = await getFinding(db, findingId);
  if (!finding) return undefined;
  const review = await getReview(db, finding.reviewId);
  if (!review) return undefined;
  const [pull] = await db
    .select()
    .from(t.pullRequests)
    .where(eq(t.pullRequests.id, review.prId));
  if (!pull) return undefined;
  return { finding, review, pull };
}

export async function setFindingAccepted(
  db: Db,
  findingId: string,
  at: Date | null,
): Promise<FindingRow | undefined> {
  const [row] = await db
    .update(t.findings)
    .set({ acceptedAt: at, dismissedAt: null })
    .where(eq(t.findings.id, findingId))
    .returning();
  return row;
}

export async function setFindingDismissed(
  db: Db,
  findingId: string,
  at: Date | null,
): Promise<FindingRow | undefined> {
  const [row] = await db
    .update(t.findings)
    .set({ dismissedAt: at, acceptedAt: null })
    .where(eq(t.findings.id, findingId))
    .returning();
  return row;
}
