"use client";

import { useTranslations } from "next-intl";
import type { AgentEvalCaseResult, AgentEvalRunDetail } from "@devdigest/shared";

export interface RunDetailProps {
  detail: AgentEvalRunDetail;
}

type Loc = { file: string; start_line: number; end_line: number; title?: string | null };

const loc = (e: Loc) => `${e.file}:${e.start_line}-${e.end_line}${e.title ? ` ${e.title}` : ""}`;

function LocList({ label, items }: { label: string; items: Loc[] }) {
  if (items.length === 0) return null;
  return (
    <div style={{ marginTop: 6 }}>
      <strong style={{ fontSize: 12.5 }}>{label}</strong>
      <ul style={{ margin: "2px 0 0", paddingLeft: 18, fontSize: 12.5 }}>
        {items.map((e, i) => (
          <li key={i}>{loc(e)}</li>
        ))}
      </ul>
    </div>
  );
}

function CaseResult({ r }: { r: AgentEvalCaseResult }) {
  const t = useTranslations("eval.runDetail");
  const to = useTranslations("eval.outcome");
  const tm = useTranslations("eval.metrics");
  const na = tm("notApplicable");
  const tokens = r.tokens_in == null && r.tokens_out == null ? na : `${r.tokens_in ?? 0} / ${r.tokens_out ?? 0}`;
  return (
    <li style={{ padding: "10px 0", borderTop: "1px solid var(--border)", listStyle: "none" }}>
      <div style={{ display: "flex", gap: 10, alignItems: "baseline" }}>
        <strong style={{ fontSize: 13.5 }}>{r.case_name}</strong>
        <span style={{ fontSize: 12.5 }}>{to(r.outcome)}</span>
      </div>
      {r.error && (
        <p role="alert" style={{ margin: "4px 0", color: "var(--crit)", fontSize: 12.5 }}>
          {t("errorReason", { reason: r.error })}
        </p>
      )}
      <LocList label={t("matched")} items={r.matched} />
      <LocList label={t("missed")} items={r.missed} />
      <LocList label={t("violated")} items={r.violated} />
      <LocList label={t("grounded")} items={r.findings} />
      {r.dropped.length > 0 && (
        <ul style={{ margin: "6px 0 0", paddingLeft: 18, fontSize: 12.5 }}>
          {r.dropped.map((d, i) => (
            <li key={i}>
              {loc(d.finding)} — {t("droppedReason", { reason: d.reason })}
            </li>
          ))}
        </ul>
      )}
      <div className="tnum" style={{ marginTop: 6, fontSize: 12, color: "var(--text-muted)" }}>
        {t("tokens")}: {tokens} · {t("cost")}: {r.cost_usd == null ? na : `$${r.cost_usd.toFixed(3)}`} ·{" "}
        {t("duration")}: {r.duration_ms == null ? na : `${(r.duration_ms / 1000).toFixed(1)}s`}
      </div>
    </li>
  );
}

/** Per-case results of one eval run. Finding text is untrusted: rendered as plain text only. */
export function RunDetail({ detail }: RunDetailProps) {
  const t = useTranslations("eval.runDetail");
  const { run, results } = detail;
  return (
    <section aria-label={t("title")}>
      <h3 style={{ margin: "0 0 8px", fontSize: 14, fontWeight: 600 }}>{t("title")}</h3>
      {run.failure_reason && (
        <p role="alert" style={{ color: "var(--crit)", fontSize: 13 }}>
          {t("errorReason", { reason: run.failure_reason })}
        </p>
      )}
      {results.length === 0 ? (
        <p style={{ color: "var(--text-muted)", fontSize: 13 }}>{t("noCases")}</p>
      ) : (
        <ul style={{ margin: 0, padding: 0 }}>
          {results.map((r) => (
            <CaseResult key={r.case_id} r={r} />
          ))}
        </ul>
      )}
    </section>
  );
}
