import type { AgentEvalCaseInput } from "@devdigest/shared";
import { EvalExpectation } from "@devdigest/shared/contracts/eval-pipeline";
import { z } from "zod";

export type FieldKey = "name" | "diff" | "title" | "body" | "notes" | "expectations" | "agent";
export type FieldErrors = Partial<Record<FieldKey, string[]>>;

const ExpectationList = z.array(EvalExpectation);

export function formatExpectations(list: ReadonlyArray<EvalExpectation>): string {
  return JSON.stringify(list, null, 2);
}

export type ParsedExpectations =
  | { ok: true; value: EvalExpectation[] }
  | { ok: false };

/** Parses the raw JSON textarea; valid only if it matches `EvalExpectation[]`. */
export function parseExpectations(text: string): ParsedExpectations {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false };
  }
  const r = ExpectationList.safeParse(raw);
  return r.success ? { ok: true, value: r.data } : { ok: false };
}

const PATH_TO_FIELD: Record<string, FieldKey> = {
  name: "name",
  input_diff: "diff",
  diff: "diff",
  "input_meta.title": "title",
  "input_meta.body": "body",
  notes: "notes",
  expectations: "expectations",
  agent_id: "agent",
};

/** Maps one server issue path (`expectations[0].file`, `input_meta.title`) to a form field. */
export function fieldForPath(path: string): FieldKey | undefined {
  const norm = path.replace(/\[\d+\]/g, "");
  if (PATH_TO_FIELD[norm]) return PATH_TO_FIELD[norm];
  const root = norm.split(".")[0] ?? "";
  return PATH_TO_FIELD[root];
}

/** Turns a 422 `details` array (`{path, message}[]`) into per-field messages. Unknown paths go to `unmapped`. */
export function mapFieldErrors(details: unknown): { fields: FieldErrors; unmapped: string[] } {
  const fields: FieldErrors = {};
  const unmapped: string[] = [];
  if (!Array.isArray(details)) return { fields, unmapped };
  for (const d of details) {
    if (!d || typeof d !== "object") continue;
    const { path, message } = d as { path?: unknown; message?: unknown };
    if (typeof message !== "string") continue;
    const key = typeof path === "string" ? fieldForPath(path) : undefined;
    if (key) (fields[key] ??= []).push(message);
    else unmapped.push(message);
  }
  return { fields, unmapped };
}

/** Reads `existing_case_id` from a 409 error body's `details`. */
export function existingCaseId(details: unknown): string | undefined {
  if (!details || typeof details !== "object") return undefined;
  const id = (details as { existing_case_id?: unknown }).existing_case_id;
  return typeof id === "string" && id ? id : undefined;
}

export interface CaseFormValues {
  name: string;
  diff: string;
  title: string;
  body: string;
  notes: string;
  expectations: EvalExpectation[];
  sourceFindingId?: string | null;
}

/** Builds the strict server payload — only keys `AgentEvalCaseInput` allows. */
export function buildInput(v: CaseFormValues): AgentEvalCaseInput {
  const title = v.title.trim();
  const body = v.body.trim();
  return {
    name: v.name.trim(),
    input_diff: v.diff,
    ...(title || body ? { input_meta: { title: title || null, body: body || null } } : {}),
    expectations: v.expectations,
    ...(v.notes.trim() ? { notes: v.notes.trim() } : {}),
    ...(v.sourceFindingId ? { source_finding_id: v.sourceFindingId } : {}),
  };
}
