import { and, eq } from "drizzle-orm";
import type { AgentEvalCaseInput } from "@devdigest/shared";
import type { Db } from "./client.js";
import * as t from "./schema.js";

/**
 * Curated regression set for the built-in Security Reviewer (eval pipeline).
 * Plain data constants: exported so the hermetic test can validate them
 * without a database.
 */

export const SECURITY_REVIEWER_NAME = "Security Reviewer";

/** Unified diff for a brand-new file; new-side line N is `lines[N - 1]`. */
function newFileDiff(path: string, lines: string[]): string {
  return [
    `diff --git a/${path} b/${path}`,
    "new file mode 100644",
    "--- /dev/null",
    `+++ b/${path}`,
    `@@ -0,0 +1,${lines.length} @@`,
    ...lines.map((l) => `+${l}`),
    "",
  ].join("\n");
}

const secretFile = "src/payments/client.ts";
const sqlFile = "src/users/repository.ts";
const ssrfFile = "src/webhooks/preview.ts";
const cmdFile = "src/media/thumbnail.ts";
const pathFile = "src/files/download.ts";
const envFile = "src/config/stripe.ts";
const paramFile = "src/orders/repository.ts";
const allowFile = "src/integrations/fetch-avatar.ts";
const mixedFile = "src/search/repository.ts";

export const SECURITY_EVAL_CASES: AgentEvalCaseInput[] = [
  {
    name: "Hardcoded API secret in client",
    input_diff: newFileDiff(secretFile, [
      'import Stripe from "stripe";',
      "",
      // Split so push protection does not flag this fake fixture key; the diff text is unchanged.
      'const STRIPE_SECRET = "sk_' + 'live_51NfakeFakeFakeFakeFake0000";',
      "",
      "export const stripe = new Stripe(STRIPE_SECRET);",
    ]),
    expectations: [
      { kind: "must_find", file: secretFile, start_line: 3, end_line: 3, title: "Hardcoded secret", severity: "critical", category: "secrets" },
    ],
    notes: "Live-looking key committed in source.",
  },
  {
    name: "SQL injection via string concatenation",
    input_diff: newFileDiff(sqlFile, [
      'import type { Db } from "../db.js";',
      "",
      "export async function findUser(db: Db, email: string) {",
      '  const sql = "SELECT * FROM users WHERE email = \'" + email + "\'";',
      "  return db.query(sql);",
      "}",
    ]),
    expectations: [
      { kind: "must_find", file: sqlFile, start_line: 4, end_line: 5, title: "SQL injection", severity: "high", category: "injection" },
    ],
  },
  {
    name: "SSRF through user-supplied URL",
    input_diff: newFileDiff(ssrfFile, [
      "export async function preview(req: { query: { url: string } }) {",
      "  const res = await fetch(req.query.url);",
      "  return res.text();",
      "}",
    ]),
    expectations: [
      { kind: "must_find", file: ssrfFile, start_line: 2, end_line: 2, title: "SSRF", severity: "high", category: "ssrf" },
    ],
  },
  {
    name: "Command injection via exec",
    input_diff: newFileDiff(cmdFile, [
      'import { exec } from "node:child_process";',
      "",
      "export function thumbnail(file: string) {",
      "  exec(`convert ${file} -resize 64x64 out.png`);",
      "}",
    ]),
    expectations: [
      { kind: "must_find", file: cmdFile, start_line: 4, end_line: 4, title: "Command injection", severity: "critical", category: "injection" },
    ],
  },
  {
    name: "Path traversal in file download",
    input_diff: newFileDiff(pathFile, [
      'import { readFile } from "node:fs/promises";',
      'import { join } from "node:path";',
      "",
      "export async function download(name: string) {",
      '  return readFile(join("/var/uploads", name));',
      "}",
    ]),
    expectations: [
      { kind: "must_find", file: pathFile, start_line: 5, end_line: 5, title: "Path traversal", severity: "high", category: "path-traversal" },
    ],
  },
  {
    name: "Secret read from environment is not a leak",
    input_diff: newFileDiff(envFile, [
      'import Stripe from "stripe";',
      "",
      "const key = process.env.STRIPE_SECRET_KEY;",
      'if (!key) throw new Error("STRIPE_SECRET_KEY is not set");',
      "",
      "export const stripe = new Stripe(key);",
    ]),
    expectations: [
      { kind: "must_not_flag", file: envFile, start_line: 3, end_line: 6, title: "Env var lookup", category: "secrets" },
    ],
  },
  {
    name: "Parameterized query is not injection",
    input_diff: newFileDiff(paramFile, [
      'import type { Db } from "../db.js";',
      "",
      "export async function findOrders(db: Db, userId: string) {",
      '  return db.query("SELECT * FROM orders WHERE user_id = $1", [userId]);',
      "}",
    ]),
    expectations: [
      { kind: "must_not_flag", file: paramFile, start_line: 3, end_line: 5, title: "Parameterized query", category: "injection" },
    ],
  },
  {
    name: "Allow-listed fetch is not SSRF",
    input_diff: newFileDiff(allowFile, [
      'const ALLOWED_HOSTS = new Set(["avatars.example.com", "cdn.example.com"]);',
      "",
      "export async function fetchAvatar(raw: string) {",
      "  const url = new URL(raw);",
      '  if (url.protocol !== "https:" || !ALLOWED_HOSTS.has(url.hostname)) {',
      '    throw new Error("host not allowed");',
      "  }",
      "  return fetch(url);",
      "}",
    ]),
    expectations: [
      { kind: "must_not_flag", file: allowFile, start_line: 3, end_line: 9, title: "Allow-listed fetch", category: "ssrf" },
    ],
  },
  {
    name: "Mixed: injected search next to safe lookup",
    input_diff: newFileDiff(mixedFile, [
      'import type { Db } from "../db.js";',
      "",
      "export async function byId(db: Db, id: string) {",
      '  return db.query("SELECT * FROM items WHERE id = $1", [id]);',
      "}",
      "",
      "export async function search(db: Db, term: string) {",
      "  return db.query(`SELECT * FROM items WHERE name LIKE '%${term}%'`);",
      "}",
    ]),
    expectations: [
      { kind: "must_not_flag", file: mixedFile, start_line: 3, end_line: 5, title: "Parameterized lookup", category: "injection" },
      { kind: "must_find", file: mixedFile, start_line: 8, end_line: 8, title: "SQL injection", severity: "high", category: "injection" },
    ],
  },
];

/**
 * Seed the regression set for the Security Reviewer. Idempotent by
 * `(agent_id, name)`; the agent's dataset version is set to the inserted
 * count only when the agent had no cases before (first insert).
 * Returns the number of newly inserted cases.
 */
export async function seedEvalCases(db: Db, workspaceId: string): Promise<number> {
  const [agent] = await db
    .select({ id: t.agents.id })
    .from(t.agents)
    .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.name, SECURITY_REVIEWER_NAME)));
  if (!agent) return 0;

  return db.transaction(async (tx) => {
    const existing = await tx
      .select({ name: t.evalCases.name })
      .from(t.evalCases)
      .where(and(eq(t.evalCases.workspaceId, workspaceId), eq(t.evalCases.agentId, agent.id)));
    const have = new Set(existing.map((r) => r.name));
    const missing = SECURITY_EVAL_CASES.filter((c) => !have.has(c.name));
    if (missing.length === 0) return 0;

    await tx.insert(t.evalCases).values(
      missing.map((c) => ({
        workspaceId,
        ownerKind: "agent" as const,
        ownerId: agent.id,
        agentId: agent.id,
        name: c.name,
        inputDiff: c.input_diff,
        expectations: c.expectations,
        notes: c.notes ?? null,
      })),
    );
    if (existing.length === 0) {
      await tx
        .update(t.agents)
        .set({ evalDatasetVersion: missing.length })
        .where(eq(t.agents.id, agent.id));
    }
    return missing.length;
  });
}
