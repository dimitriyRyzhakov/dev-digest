import type { AgentEvalRun } from "@devdigest/shared";

export type DiffLine = { type: "same" | "add" | "del"; text: string };

const DASH = "—";

/** Fraction (0..1) -> "87%". Missing / non-finite -> "—". */
export function formatPct(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  return `${Math.round(value * 100)}%`;
}

/** Delta as a fraction (0.04) -> "+4 pt ↑" / "−3 pt ↓" / "0 pt →". Missing -> "—". */
export function formatDelta(delta: number | null | undefined): string {
  if (delta == null || !Number.isFinite(delta)) return DASH;
  const points = Math.round(delta * 100);
  if (points === 0) return "0 pt →";
  return points > 0 ? `+${points} pt ↑` : `−${Math.abs(points)} pt ↓`;
}

const isCompleted = (r: AgentEvalRun) =>
  r.status === "completed" || r.status === "completed_with_errors";

/** The two most recent completed runs as [latest, previous]; fewer -> []. */
export function latestTwoCompleted(runs: AgentEvalRun[]): AgentEvalRun[] {
  const done = runs
    .filter(isCompleted)
    .sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at));
  return done.length >= 2 ? done.slice(0, 2) : [];
}

/** Exactly two runs, same agent, both with metrics and not failed. */
export function canCompare(selected: AgentEvalRun[]): boolean {
  if (selected.length !== 2) return false;
  const [a, b] = selected as [AgentEvalRun, AgentEvalRun];
  return (
    a.agent_id === b.agent_id &&
    isCompleted(a) &&
    isCompleted(b) &&
    a.metrics != null &&
    b.metrics != null
  );
}

export function datasetMismatch(a: AgentEvalRun, b: AgentEvalRun): boolean {
  return a.dataset_version !== b.dataset_version;
}

/** Line diff via LCS. */
export function lineDiff(a: string, b: string): DiffLine[] {
  const x = a === "" ? [] : a.split("\n");
  const y = b === "" ? [] : b.split("\n");
  const n = x.length;
  const m = y.length;
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i]![j] = x[i] === y[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) {
      out.push({ type: "same", text: x[i]! });
      i++;
      j++;
    } else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) {
      out.push({ type: "del", text: x[i++]! });
    } else {
      out.push({ type: "add", text: y[j++]! });
    }
  }
  while (i < n) out.push({ type: "del", text: x[i++]! });
  while (j < m) out.push({ type: "add", text: y[j++]! });
  return out;
}

export type SkillRef = { id: string; name: string; version: number };
export type SkillDiffEntry = {
  type: "same" | "add" | "del" | "changed";
  name: string;
  from?: number;
  to?: number;
};

/** Diff of two skill lists keyed by id: added, removed, version-changed, unchanged. */
export function skillListDiff(a: SkillRef[], b: SkillRef[]): SkillDiffEntry[] {
  const out: SkillDiffEntry[] = [];
  const bById = new Map(b.map((s) => [s.id, s]));
  const aIds = new Set(a.map((s) => s.id));
  for (const s of a) {
    const next = bById.get(s.id);
    if (!next) out.push({ type: "del", name: s.name, from: s.version });
    else if (next.version !== s.version)
      out.push({ type: "changed", name: next.name, from: s.version, to: next.version });
    else out.push({ type: "same", name: s.name, from: s.version, to: s.version });
  }
  for (const s of b) if (!aIds.has(s.id)) out.push({ type: "add", name: s.name, to: s.version });
  return out;
}
