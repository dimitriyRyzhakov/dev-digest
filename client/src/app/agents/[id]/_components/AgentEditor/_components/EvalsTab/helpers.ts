import type { AgentEvalCase, AgentEvalRun } from "@devdigest/shared";

type MetricKey = "recall" | "precision" | "grounding_pass_rate";

const isCompleted = (r: AgentEvalRun) => r.status === "completed" || r.status === "completed_with_errors";
const byStartedDesc = (a: AgentEvalRun, b: AgentEvalRun) => Date.parse(b.started_at) - Date.parse(a.started_at);

export interface LatestRunView {
  latest: AgentEvalRun | null;
  deltas: { recall: number | null; precision: number | null; grounding: number | null };
}

function delta(a: AgentEvalRun, b: AgentEvalRun | undefined, key: MetricKey): number | null {
  const x = a.metrics?.[key];
  const y = b?.metrics?.[key];
  return x == null || y == null ? null : x - y;
}

/** Latest completed run plus metric deltas vs the previous completed run (null when there is none). */
export function latestRunView(runs: AgentEvalRun[]): LatestRunView {
  const done = runs.filter(isCompleted).sort(byStartedDesc);
  const latest = done[0] ?? null;
  const prev = done[1];
  if (!latest) return { latest: null, deltas: { recall: null, precision: null, grounding: null } };
  return {
    latest,
    deltas: {
      recall: delta(latest, prev, "recall"),
      precision: delta(latest, prev, "precision"),
      grounding: delta(latest, prev, "grounding_pass_rate"),
    },
  };
}

export function countKind(c: AgentEvalCase, kind: "must_find" | "must_not_flag"): number {
  return c.expectations.filter((e) => e.kind === kind).length;
}

export function activeRun(runs: AgentEvalRun[]): AgentEvalRun | undefined {
  return runs.find((r) => r.status === "queued" || r.status === "running");
}
