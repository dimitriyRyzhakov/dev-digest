"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { AgentEvalRun } from "@devdigest/shared";
import { canCompare, formatPct } from "../helpers";
import { RunStatusBadge } from "../RunStatusBadge";

export interface RunHistoryProps {
  runs: AgentEvalRun[];
  /** Called with [older, newer] when Compare is pressed. */
  onCompare: (a: AgentEvalRun, b: AgentEvalRun) => void;
  onOpenRun: (run: AgentEvalRun) => void;
}

const MAX_SELECTED = 2;
const cell = { padding: "8px 10px", textAlign: "left" as const, fontSize: 13 };

const byStartedDesc = (a: AgentEvalRun, b: AgentEvalRun) => Date.parse(b.started_at) - Date.parse(a.started_at);

function isActive(run: AgentEvalRun) {
  return run.status === "queued" || run.status === "running";
}

/** Eval run history table, newest first, with two-run selection for comparison. */
export function RunHistory({ runs, onCompare, onOpenRun }: RunHistoryProps) {
  const t = useTranslations("eval.history");
  const tm = useTranslations("eval.metrics");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const sorted = [...runs].sort(byStartedDesc);
  const selected = selectedIds
    .map((id) => runs.find((r) => r.id === id))
    .filter((r): r is AgentEvalRun => r != null);
  const compareEnabled = canCompare(selected);

  const toggle = (id: string) =>
    setSelectedIds((cur) =>
      cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id].slice(-MAX_SELECTED),
    );

  const handleCompare = () => {
    if (!compareEnabled) return;
    const [older, newer] = [...selected].sort((a, b) => -byStartedDesc(a, b)) as [AgentEvalRun, AgentEvalRun];
    onCompare(older, newer);
  };

  if (sorted.length === 0) {
    return (
      <section aria-label={t("title")}>
        <h3 style={{ margin: "0 0 8px", fontSize: 14, fontWeight: 600 }}>{t("title")}</h3>
        <p style={{ color: "var(--text-muted)", fontSize: 13 }}>{t("empty")}</p>
      </section>
    );
  }

  const na = tm("notApplicable");
  return (
    <section aria-label={t("title")}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
        <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>{t("title")}</h3>
        <Button
          size="sm"
          disabled={!compareEnabled}
          title={compareEnabled ? undefined : t("compareDisabled")}
          onClick={handleCompare}
        >
          {t("compare")}
        </Button>
      </div>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th style={cell}>{t("columns.select")}</th>
            <th style={cell}>{t("columns.status")}</th>
            <th style={cell}>{t("columns.model")}</th>
            <th style={cell}>{t("columns.configVersion")}</th>
            <th style={cell}>{t("columns.datasetVersion")}</th>
            <th style={cell}>{t("columns.recall")}</th>
            <th style={cell}>{t("columns.precision")}</th>
            <th style={cell}>{t("columns.grounding")}</th>
            <th style={cell}>{t("columns.cost")}</th>
            <th style={cell}>{t("columns.duration")}</th>
            <th style={cell}>{t("columns.ranAt")}</th>
            <th style={cell}>
              <span style={{ position: "absolute", left: -9999 }}>{t("openDetail")}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((run) => {
            const m = run.metrics;
            const pct = (v: number | null | undefined) => (v == null ? na : formatPct(v));
            return (
              <tr
                key={run.id}
                onClick={() => onOpenRun(run)}
                style={{ cursor: "pointer", borderTop: "1px solid var(--border)" }}
              >
                <td style={cell} onClick={(e) => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    aria-label={t("select", { id: run.id })}
                    checked={selectedIds.includes(run.id)}
                    onChange={() => toggle(run.id)}
                  />
                </td>
                <td style={cell}>
                  <RunStatusBadge status={run.status} />
                  {isActive(run) && (
                    <div style={{ marginTop: 4 }}>
                      <progress
                        value={run.progress.done}
                        max={Math.max(run.progress.total, 1)}
                        aria-label={t("progress", run.progress)}
                        style={{ width: 80 }}
                      />{" "}
                      <span className="tnum" style={{ fontSize: 12 }}>
                        {t("progress", run.progress)}
                      </span>
                    </div>
                  )}
                </td>
                <td style={cell}>{run.config_snapshot.model}</td>
                <td style={cell} className="tnum">{run.config_version}</td>
                <td style={cell} className="tnum">{run.dataset_version}</td>
                <td style={cell} className="tnum">{pct(m?.recall)}</td>
                <td style={cell} className="tnum">{pct(m?.precision)}</td>
                <td style={cell} className="tnum">{pct(m?.grounding_pass_rate)}</td>
                <td style={cell} className="tnum">{run.cost_usd == null ? na : `$${run.cost_usd.toFixed(3)}`}</td>
                <td style={cell} className="tnum">
                  {run.duration_ms == null ? na : `${(run.duration_ms / 1000).toFixed(1)}s`}
                </td>
                <td style={cell}>{new Date(run.started_at).toLocaleString()}</td>
                <td style={cell}>
                  <Button
                    size="sm"
                    kind="ghost"
                    aria-label={`${t("openDetail")} ${run.id}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenRun(run);
                    }}
                  >
                    →
                  </Button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
