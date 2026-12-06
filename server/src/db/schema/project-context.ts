/**
 * M5 — Project context.
 *
 *   - projectDocScans      — 1:1 per repo: the last doc scan of the default
 *                            branch (commit sha, time, total found, ≤500 docs
 *                            as jsonb). Replaced only after a successful sync.
 *   - agentDocAttachments  — ordered doc paths bound to (agent, repo).
 *   - skillDocAttachments  — ordered doc paths bound to (skill, repo).
 *
 * Attachments are one row per (owner, repo, path) with a `position` column (not
 * an ordered jsonb list) so "used by" counts are a GROUP BY and deleting an
 * agent, a skill or a repo cascades (AC-13). Attaching never bumps the agent /
 * skill version (AC-10/11).
 */
import { pgTable, uuid, text, integer, jsonb, timestamp, primaryKey, index } from 'drizzle-orm/pg-core';
import { workspaces } from './core';
import { repos } from './repos';
import { agents } from './agents';
import { skills } from './skills';

export const projectDocScans = pgTable(
  'project_doc_scans',
  {
    repoId: uuid('repo_id')
      .primaryKey()
      .references(() => repos.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    commitSha: text('commit_sha').notNull(),
    scannedAt: timestamp('scanned_at', { withTimezone: true }).defaultNow().notNull(),
    totalFound: integer('total_found').notNull(),
    /** `ProjectDoc[]` (contracts/project-context.ts), parsed with Zod on read. */
    docs: jsonb('docs').notNull(),
  },
  (t) => ({
    wsIdx: index('project_doc_scans_ws_idx').on(t.workspaceId),
  }),
);

export const agentDocAttachments = pgTable(
  'agent_doc_attachments',
  {
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    repoId: uuid('repo_id')
      .notNull()
      .references(() => repos.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    position: integer('position').notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.agentId, t.repoId, t.path] }),
    // Used-by counts and the repo delete cascade filter by repo_id alone.
    repoIdx: index('agent_doc_attachments_repo_idx').on(t.repoId),
  }),
);

export const skillDocAttachments = pgTable(
  'skill_doc_attachments',
  {
    skillId: uuid('skill_id')
      .notNull()
      .references(() => skills.id, { onDelete: 'cascade' }),
    repoId: uuid('repo_id')
      .notNull()
      .references(() => repos.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    position: integer('position').notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.skillId, t.repoId, t.path] }),
    repoIdx: index('skill_doc_attachments_repo_idx').on(t.repoId),
  }),
);
