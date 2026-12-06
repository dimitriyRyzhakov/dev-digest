import type {
  InheritedProjectDoc,
  ProjectContextEntry,
  ProjectContextSkipReason,
  ProjectDoc,
} from "@devdigest/shared";

/** One row of the picker: a scanned doc, or an attached path that is gone from the scan. */
export interface PickerRow {
  path: string;
  /** Scan entry; null for a missing attached path. */
  doc: ProjectDoc | null;
  attached: boolean;
  missing: boolean;
  /** Position in the attached list, -1 when not attached. */
  attachIndex: number;
}

/** `specs/api/a.md` → name `a.md`, folder `specs/api/` (root files have folder ""). */
export function splitPath(path: string): { name: string; folder: string } {
  const cut = path.lastIndexOf("/");
  return cut < 0 ? { name: path, folder: "" } : { name: path.slice(cut + 1), folder: path.slice(0, cut + 1) };
}

/**
 * Attached paths first, in send order (incl. missing ones), then every other
 * scanned doc in scan order (byte-sorted by the server).
 */
export function buildRows(docs: ProjectDoc[], attached: string[], missing: string[]): PickerRow[] {
  const byPath = new Map(docs.map((d) => [d.path, d]));
  const missingSet = new Set(missing);
  const attachedSet = new Set(attached);
  const head = attached.map((path, attachIndex) => {
    const doc = byPath.get(path) ?? null;
    return { path, doc, attached: true, missing: doc === null || missingSet.has(path), attachIndex };
  });
  const rest = docs
    .filter((d) => !attachedSet.has(d.path))
    .map((doc) => ({ path: doc.path, doc, attached: false, missing: false, attachIndex: -1 }));
  return [...head, ...rest];
}

/** Tick appends at the end; untick removes. Returns the same array when nothing changes. */
export function toggleAttached(attached: string[], path: string, checked: boolean): string[] {
  const has = attached.includes(path);
  if (checked === has) return attached;
  return checked ? [...attached, path] : attached.filter((p) => p !== path);
}

/** Move one attached path; out-of-range or no-op moves return the same array. */
export function moveAttached(attached: string[], from: number, to: number): string[] {
  if (from === to || from < 0 || to < 0 || from >= attached.length || to >= attached.length) return attached;
  const next = [...attached];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item as string);
  return next;
}

export function matchesFilter(path: string, filter: string): boolean {
  const q = filter.trim().toLowerCase();
  return q === "" || path.toLowerCase().includes(q);
}

/** How often each path is attached across the agent's own list and its skills' lists. */
export function attachCounts(attached: string[], inherited: InheritedProjectDoc[] = []): Map<string, number> {
  const counts = new Map<string, number>();
  for (const path of [...attached, ...inherited.map((d) => d.path)]) counts.set(path, (counts.get(path) ?? 0) + 1);
  return counts;
}

export interface PlanWarnings {
  /** Docs that will be cut to the per-doc token cap. */
  truncated: string[];
  /** Docs a run would not send, with the reason. */
  skipped: { path: string; reason: ProjectContextSkipReason }[];
}

/** Warnings read from the server's send plan (same rules as a run). */
export function planWarnings(plan: ProjectContextEntry[]): PlanWarnings {
  return {
    truncated: plan.filter((e) => e.status === "sent" && e.truncated).map((e) => e.path),
    skipped: plan
      .filter((e) => e.status === "skipped")
      .map((e) => ({ path: e.path, reason: e.skip_reason ?? "not_found" })),
  };
}

/** Tokens to show for a row: the planned value when attached, else the scan's. */
export function rowTokens(row: PickerRow, planByPath: Map<string, ProjectContextEntry>): number | null {
  return planByPath.get(row.path)?.tokens ?? row.doc?.tokens ?? null;
}
