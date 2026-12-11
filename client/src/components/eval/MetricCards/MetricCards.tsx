"use client";

import { useTranslations } from "next-intl";
import { MetricCard } from "@devdigest/ui";
import type { AgentEvalRun } from "@devdigest/shared";
import { formatDelta, formatPct } from "../helpers";

type Deltas = Partial<Record<"recall" | "precision" | "grounding", number | null>>;

function Value({ text, delta }: { text: string; delta?: number | null }) {
  return (
    <>
      {text}
      {delta != null && (
        <span className="tnum" style={{ marginLeft: 8, fontSize: 13, fontWeight: 600, color: "var(--text-muted)" }}>
          {formatDelta(delta)}
        </span>
      )}
    </>
  );
}

/** KPI row for one eval run. `deltas` are fraction differences vs a previous run. */
export function MetricCards({ run, deltas }: { run: AgentEvalRun; deltas?: Deltas }) {
  const t = useTranslations("eval.metrics");
  const m = run.metrics;
  const na = t("notApplicable");
  const pct = (v: number | null | undefined) => (v == null ? na : formatPct(v));
  const count = (v: number | undefined) => (v == null ? na : String(v));
  const cost = run.cost_usd == null ? na : `$${run.cost_usd.toFixed(3)}`;
  const duration = run.duration_ms == null ? na : `${(run.duration_ms / 1000).toFixed(1)}s`;

  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
      <MetricCard label={t("recall")} value={<Value text={pct(m?.recall)} delta={deltas?.recall} />} />
      <MetricCard label={t("precision")} value={<Value text={pct(m?.precision)} delta={deltas?.precision} />} />
      <MetricCard
        label={t("groundingPassRate")}
        value={<Value text={pct(m?.grounding_pass_rate)} delta={deltas?.grounding} />}
      />
      <MetricCard label={t("invalidCitations")} value={count(m?.invalid_citations)} />
      <MetricCard label={t("unlabeled")} value={count(m?.unlabeled)} />
      <MetricCard
        label={t("casesPassed")}
        value={m ? t("casesPassedValue", { passed: m.cases_passed, total: m.cases_scored }) : na}
      />
      <MetricCard label={t("cost")} value={cost} />
      <MetricCard label={t("duration")} value={duration} />
    </div>
  );
}
