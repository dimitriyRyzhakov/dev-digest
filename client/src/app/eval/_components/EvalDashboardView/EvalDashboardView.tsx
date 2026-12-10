/* /eval — agents with eval cases (latest metrics + trend) and recent runs across agents. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Skeleton, Sparkline } from "@devdigest/ui";
import { AppShell } from "../../../../components/app-shell";
import { useEvalDashboard } from "../../../../lib/hooks/evals";
import { RunStatusBadge } from "../../../../components/eval/RunStatusBadge";
import { formatPct } from "../../../../components/eval/helpers";

const cell: React.CSSProperties = { padding: "8px 10px", textAlign: "left", fontSize: 13 };
const head: React.CSSProperties = { ...cell, color: "var(--text-muted)", fontWeight: 600 };

export function EvalDashboardView() {
  const t = useTranslations("eval.dashboard");
  const tp = useTranslations("eval.page");
  const tm = useTranslations("eval.metrics");
  const { data, isLoading, isError, refetch } = useEvalDashboard();

  const crumb = [{ label: tp("crumbSkillsLab") }, { label: tp("crumbEvalDashboard") }];
  const agents = data?.agents ?? [];
  const recent = data?.recent_runs ?? [];

  let body: React.ReactNode;
  if (isError) {
    body = <ErrorState title={t("defaultTitle")} body="" onRetry={() => refetch()} />;
  } else if (isLoading) {
    body = (
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }} aria-label={t("loading")}>
        <Skeleton height={24} width={240} />
        <Skeleton height={160} />
      </div>
    );
  } else if (agents.length === 0) {
    body = <EmptyState icon="FlaskConical" title={t("defaultTitle")} body={t("empty")} />;
  } else {
    body = (
      <>
        <section aria-label={t("agentsHeading")}>
          <h2 style={{ fontSize: 14, fontWeight: 600, margin: "0 0 8px" }}>{t("agentsHeading")}</h2>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={head}>{t("agent")}</th>
                <th style={head}>{t("model")}</th>
                <th style={head}>{t("latestRecall")}</th>
                <th style={head}>{t("latestPrecision")}</th>
                <th style={head}>{t("latestGrounding")}</th>
                <th style={head}>{t("casesPassed")}</th>
                <th style={head}>{t("trend")}</th>
              </tr>
            </thead>
            <tbody>
              {agents.map((a) => {
                const m = a.latest_run?.metrics;
                const recallSeries = a.trend.map((p) => p.recall).filter((v): v is number => v != null);
                return (
                  <tr key={a.agent_id} style={{ borderTop: "1px solid var(--border)" }}>
                    <td style={cell}>
                      <Link href={`/eval/${a.agent_id}`} style={{ fontWeight: 600 }}>
                        {a.name}
                      </Link>
                    </td>
                    <td style={cell}>{a.model}</td>
                    <td style={cell} className="tnum">{formatPct(m?.recall)}</td>
                    <td style={cell} className="tnum">{formatPct(m?.precision)}</td>
                    <td style={cell} className="tnum">{formatPct(m?.grounding_pass_rate)}</td>
                    <td style={cell} className="tnum">
                      {m ? tm("casesPassedValue", { passed: m.cases_passed, total: m.cases_scored }) : tm("notApplicable")}
                    </td>
                    <td style={cell}>{recallSeries.length >= 2 ? <Sparkline data={recallSeries} /> : null}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        <section aria-label={t("recentRuns")} style={{ marginTop: 28 }}>
          <h2 style={{ fontSize: 14, fontWeight: 600, margin: "0 0 8px" }}>{t("recentRuns")}</h2>
          {recent.length === 0 ? (
            <p style={{ color: "var(--text-muted)", fontSize: 13 }}>{t("noRuns")}</p>
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={head}>{t("agent")}</th>
                  <th style={head}>{t("table.ranAt")}</th>
                  <th style={head}>{t("table.recall")}</th>
                  <th style={head}>{t("table.precision")}</th>
                  <th style={head}>{t("table.citation")}</th>
                  <th style={head} />
                </tr>
              </thead>
              <tbody>
                {recent.map((r) => (
                  <tr key={r.id} style={{ borderTop: "1px solid var(--border)" }}>
                    <td style={cell}>
                      <Link href={`/eval/${r.agent_id}`}>{r.agent_name ?? r.agent_id}</Link>
                    </td>
                    <td style={cell}>{new Date(r.started_at).toLocaleString()}</td>
                    <td style={cell} className="tnum">{formatPct(r.metrics?.recall)}</td>
                    <td style={cell} className="tnum">{formatPct(r.metrics?.precision)}</td>
                    <td style={cell} className="tnum">{formatPct(r.metrics?.grounding_pass_rate)}</td>
                    <td style={cell}>
                      <RunStatusBadge status={r.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </>
    );
  }

  return (
    <AppShell crumb={crumb}>
      <div data-testid="eval-dashboard" style={{ padding: 28, maxWidth: 1100 }}>
        <h1 style={{ fontSize: 20, fontWeight: 700, margin: "0 0 20px" }}>{t("defaultTitle")}</h1>
        {body}
      </div>
    </AppShell>
  );
}
