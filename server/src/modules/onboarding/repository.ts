import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { OnboardingTour } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { ONBOARDING_JOB_KIND } from './constants.js';
import type { OnboardingStore, StoredTour, TourRepo } from './ports.js';

/** Timestamps may come back as Date or string depending on the driver path. */
function toIso(value: Date | string): string {
  return new Date(value).toISOString();
}

/** Postgres foreign-key violation, directly or wrapped by Drizzle (`cause`). */
function isForeignKeyViolation(err: unknown): boolean {
  for (let e: unknown = err, depth = 0; e && depth < 3; depth += 1) {
    if ((e as { code?: unknown }).code === '23503') return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}

/**
 * Drizzle implementation of the onboarding tour store (M5). One row per repo
 * in `onboarding`; the jsonb is parsed at the edge and an old-shape row reads
 * as "no tour yet" (AC-10). Reads `jobs` (owned by platform/jobs.ts) only to
 * find an active generation job for the repo (AC-2).
 */
export class OnboardingRepository implements OnboardingStore {
  constructor(private db: Db) {}

  async getRepo(workspaceId: string, repoId: string): Promise<TourRepo | undefined> {
    const [row] = await this.db
      .select({ id: t.repos.id, workspaceId: t.repos.workspaceId, owner: t.repos.owner, name: t.repos.name })
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.id, repoId)));
    return row;
  }

  async getTour(repoId: string): Promise<StoredTour | undefined> {
    const [row] = await this.db.select().from(t.onboarding).where(eq(t.onboarding.repoId, repoId));
    if (!row) return undefined;
    const parsed = OnboardingTour.safeParse(row.json);
    return {
      tour: parsed.success ? parsed.data : null,
      lastError: row.lastError,
      lastErrorAt: row.lastErrorAt ? toIso(row.lastErrorAt) : null,
    };
  }

  async saveTour(repoId: string, tour: OnboardingTour): Promise<boolean> {
    const generatedAt = new Date(tour.generated_at);
    try {
      await this.db
        .insert(t.onboarding)
        .values({ repoId, json: tour, generatedAt, lastError: null, lastErrorAt: null })
        .onConflictDoUpdate({
          target: t.onboarding.repoId,
          set: { json: tour, generatedAt, lastError: null, lastErrorAt: null },
        });
      return true;
    } catch (err) {
      // Repo deleted while the job ran (EC-21): discard the result.
      if (isForeignKeyViolation(err)) return false;
      throw err;
    }
  }

  async recordFailure(repoId: string, reason: string): Promise<void> {
    await this.db
      .update(t.onboarding)
      .set({ lastError: reason, lastErrorAt: new Date() })
      .where(eq(t.onboarding.repoId, repoId));
  }

  async findActiveJob(repoId: string, since: Date): Promise<string | null> {
    const [row] = await this.db
      .select({ id: t.jobs.id })
      .from(t.jobs)
      .where(
        and(
          eq(t.jobs.kind, ONBOARDING_JOB_KIND),
          inArray(t.jobs.status, ['queued', 'running']),
          sql`${t.jobs.payload}->>'repoId' = ${repoId}`,
          gte(t.jobs.scheduledAt, since),
        ),
      )
      .orderBy(desc(t.jobs.scheduledAt))
      .limit(1);
    return row?.id ?? null;
  }
}
