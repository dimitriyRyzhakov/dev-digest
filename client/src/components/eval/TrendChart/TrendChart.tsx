"use client";

import { useTranslations } from "next-intl";
import { LineChart } from "@devdigest/ui";
import type { AgentEvalRun, AgentEvalTrendPoint } from "@devdigest/shared";

export interface TrendChartProps {
  points: AgentEvalTrendPoint[];
  height?: number;
}

/** Completed runs with metrics -> trend points, oldest first. */
export function runsToTrendPoints(runs: AgentEvalRun[]): AgentEvalTrendPoint[] {
  return runs
    .filter((r) => (r.status === "completed" || r.status === "completed_with_errors") && r.metrics != null)
    .sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at))
    .map((r) => ({
      run_id: r.id,
      started_at: r.started_at,
      recall: r.metrics?.recall,
      precision: r.metrics?.precision,
      grounding_pass_rate: r.metrics?.grounding_pass_rate,
    }));
}

/** Not-applicable values carry the previous value forward (0 for a leading gap). */
function series(values: Array<number | null | undefined>): number[] {
  let last = 0;
  return values.map((v) => (last = v ?? last));
}

/** Recall / precision / grounding over time. Needs at least two points to draw a line. */
export function TrendChart({ points, height = 160 }: TrendChartProps) {
  const t = useTranslations("eval.metrics");
  if (points.length < 2) return null;
  const ordered = [...points].sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at));
  return (
    <div role="img" aria-label={`${t("recall")}, ${t("precision")}, ${t("groundingPassRate")}`}>
      <LineChart
        h={height}
        yMin={0}
        yMax={1}
        series={[
          { name: t("recall"), color: "var(--accent)", data: series(ordered.map((p) => p.recall)) },
          { name: t("precision"), color: "var(--ok)", data: series(ordered.map((p) => p.precision)) },
          { name: t("groundingPassRate"), color: "var(--warn)", data: series(ordered.map((p) => p.grounding_pass_rate)) },
        ]}
      />
    </div>
  );
}
