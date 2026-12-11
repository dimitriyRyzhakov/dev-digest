"use client";

import { useTranslations } from "next-intl";
import type { AgentEvalComparison, AgentEvalRun } from "@devdigest/shared";
import { datasetMismatch, formatDelta, formatPct, lineDiff, skillListDiff, type DiffLine } from "../helpers";

export interface CompareRunsProps {
  comparison: AgentEvalComparison;
}

const cell = { padding: "6px 10px", textAlign: "left" as const, fontSize: 13 };
const PREFIX: Record<DiffLine["type"], string> = { same: "  ", add: "+ ", del: "- " };
const COLOR: Record<DiffLine["type"], string> = {
  same: "var(--text-muted)",
  add: "var(--ok)",
  del: "var(--crit)",
};

type Metric = "recall" | "precision" | "grounding_pass_rate";
const METRICS: Array<{ key: Metric; label: "recall" | "precision" | "groundingPassRate" }> = [
  { key: "recall", label: "recall" },
  { key: "precision", label: "precision" },
  { key: "grounding_pass_rate", label: "groundingPassRate" },
];

function metricDelta(a: number | null | undefined, b: number | null | undefined) {
  return a == null || b == null ? null : b - a;
}

function formatCostDelta(a: number | null | undefined, b: number | null | undefined, na: string) {
  const d = metricDelta(a, b);
  if (d == null) return na;
  return `${d >= 0 ? "+" : "−"}$${Math.abs(d).toFixed(3)}`;
}

/** Side-by-side comparison of two eval runs. All text is rendered as plain text (prompts are untrusted). */
export function CompareRuns({ comparison }: CompareRunsProps) {
  const t = useTranslations("eval.compare");
  const tm = useTranslations("eval.metrics");
  const { a, b } = comparison;
  const na = tm("notApplicable");
  const pct = (v: number | null | undefined) => (v == null ? na : formatPct(v));
  const cost = (r: AgentEvalRun) => (r.cost_usd == null ? na : `$${r.cost_usd.toFixed(3)}`);

  const promptLines = lineDiff(a.config_snapshot.system_prompt, b.config_snapshot.system_prompt);
  const promptChanged = promptLines.some((l) => l.type !== "same");
  const skills = skillListDiff(a.config_snapshot.skills, b.config_snapshot.skills);
  const skillsChanged = skills.some((s) => s.type !== "same");

  const skillText = (s: (typeof skills)[number]) => {
    if (s.type === "add") return `+ ${s.name} v${s.to}`;
    if (s.type === "del") return `- ${s.name} v${s.from}`;
    if (s.type === "changed") return `~ ${s.name} v${s.from} → v${s.to}`;
    return `  ${s.name} v${s.to}`;
  };

  const rows: Array<{ label: string; a: string; b: string; delta?: string }> = [
    { label: t("model"), a: a.config_snapshot.model, b: b.config_snapshot.model },
    { label: t("configVersion"), a: String(a.config_version), b: String(b.config_version) },
    { label: t("datasetVersion"), a: String(a.dataset_version), b: String(b.dataset_version) },
    ...METRICS.map(({ key, label }) => ({
      label: tm(label),
      a: pct(a.metrics?.[key]),
      b: pct(b.metrics?.[key]),
      delta: formatDelta(metricDelta(a.metrics?.[key], b.metrics?.[key])),
    })),
    { label: tm("cost"), a: cost(a), b: cost(b), delta: formatCostDelta(a.cost_usd, b.cost_usd, na) },
  ];

  return (
    <section aria-label={t("title")}>
      <h3 style={{ margin: "0 0 8px", fontSize: 14, fontWeight: 600 }}>{t("title")}</h3>
      {datasetMismatch(a, b) && (
        <p role="alert" style={{ color: "var(--warn)", fontSize: 13, margin: "0 0 10px" }}>
          {t("datasetMismatchWarning")}
        </p>
      )}
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th style={cell} />
            <th style={cell}>{t("runA")}</th>
            <th style={cell}>{t("runB")}</th>
            <th style={cell}>{t("delta")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} style={{ borderTop: "1px solid var(--border)" }}>
              <th scope="row" style={cell}>{r.label}</th>
              <td style={cell} className="tnum">{r.a}</td>
              <td style={cell} className="tnum">{r.b}</td>
              <td style={cell} className="tnum">{r.delta ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h4 style={{ margin: "14px 0 4px", fontSize: 13 }}>{t("promptDiff")}</h4>
      {promptChanged ? (
        <pre style={{ margin: 0, fontSize: 12, whiteSpace: "pre-wrap" }}>
          {promptLines.map((l, i) => (
            <span key={i} style={{ display: "block", color: COLOR[l.type] }}>
              {PREFIX[l.type] + l.text}
            </span>
          ))}
        </pre>
      ) : (
        <p style={{ fontSize: 13, color: "var(--text-muted)" }}>{t("noPromptChanges")}</p>
      )}

      <h4 style={{ margin: "14px 0 4px", fontSize: 13 }}>{t("skillsDiff")}</h4>
      {skillsChanged ? (
        <pre style={{ margin: 0, fontSize: 12, whiteSpace: "pre-wrap" }}>
          {skills.map((s, i) => (
            <span key={i} style={{ display: "block", color: s.type === "same" ? COLOR.same : s.type === "del" ? COLOR.del : COLOR.add }}>
              {skillText(s)}
            </span>
          ))}
        </pre>
      ) : (
        <p style={{ fontSize: 13, color: "var(--text-muted)" }}>{t("noSkillChanges")}</p>
      )}
    </section>
  );
}
