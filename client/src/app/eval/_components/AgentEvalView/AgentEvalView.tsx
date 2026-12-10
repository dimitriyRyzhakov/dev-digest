/* /eval/:agentId — metric cards with deltas, trend, run history, compare + run detail modals. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { ErrorState, Modal, Skeleton } from "@devdigest/ui";
import type { AgentEvalRun } from "@devdigest/shared";
import { AppShell } from "../../../../components/app-shell";
import {
  useEvalComparison,
  useEvalDashboard,
  useEvalRun,
  useEvalRuns,
} from "../../../../lib/hooks/evals";
import { MetricCards } from "../../../../components/eval/MetricCards";
import { TrendChart, runsToTrendPoints } from "../../../../components/eval/TrendChart";
import { RunHistory } from "../../../../components/eval/RunHistory";
import { CompareRuns } from "../../../../components/eval/CompareRuns";
import { RunDetail } from "../../../../components/eval/RunDetail";
import { latestTwoCompleted } from "../../../../components/eval/helpers";

const diff = (a?: number | null, b?: number | null) => (a == null || b == null ? null : a - b);

export function AgentEvalView({ agentId }: { agentId: string }) {
  const t = useTranslations("eval.dashboard");
  const th = useTranslations("eval.history");
  const tc = useTranslations("eval.compare");
  const trd = useTranslations("eval.runDetail");
  const tp = useTranslations("eval.page");

  const { data: runs, isLoading, isError, refetch } = useEvalRuns(agentId);
  const { data: dashboard } = useEvalDashboard();
  const [pair, setPair] = React.useState<[string, string] | null>(null);
  const [openRunId, setOpenRunId] = React.useState<string | null>(null);
  const comparison = useEvalComparison(pair?.[0], pair?.[1]);
  const detail = useEvalRun(openRunId ?? undefined);

  const agent = dashboard?.agents.find((a) => a.agent_id === agentId);
  const title = agent?.name ?? t("defaultTitle");
  const crumb = [
    { label: tp("crumbSkillsLab") },
    { label: tp("crumbEvalDashboard"), href: "/eval" },
    { label: title },
  ];

  const list = runs ?? [];
  const [latest, previous] = latestTwoCompleted(list);
  const deltas = latest && previous
    ? {
        recall: diff(latest.metrics?.recall, previous.metrics?.recall),
        precision: diff(latest.metrics?.precision, previous.metrics?.precision),
        grounding: diff(latest.metrics?.grounding_pass_rate, previous.metrics?.grounding_pass_rate),
      }
    : undefined;
  const points = runsToTrendPoints(list);

  let body: React.ReactNode;
  if (isError) {
    body = <ErrorState title={title} body="" onRetry={() => refetch()} />;
  } else if (isLoading) {
    body = <Skeleton height={160} />;
  } else {
    body = (
      <>
        {latest && <MetricCards run={latest} deltas={deltas} />}
        {points.length >= 2 && (
          <section aria-label={t("metricTrend")} style={{ marginTop: 24 }}>
            <h2 style={{ fontSize: 14, fontWeight: 600, margin: "0 0 8px" }}>{t("metricTrend")}</h2>
            <TrendChart points={points} />
          </section>
        )}
        <div style={{ marginTop: 24 }}>
          <RunHistory
            runs={list}
            onCompare={(a: AgentEvalRun, b: AgentEvalRun) => setPair([a.id, b.id])}
            onOpenRun={(r: AgentEvalRun) => setOpenRunId(r.id)}
          />
        </div>
      </>
    );
  }

  return (
    <AppShell crumb={crumb}>
      <div data-testid="eval-agent" style={{ padding: 28, maxWidth: 1100 }}>
        <Link href="/eval" style={{ fontSize: 13, color: "var(--text-muted)" }}>
          {t("backToDashboard")}
        </Link>
        <h1 style={{ fontSize: 20, fontWeight: 700, margin: "8px 0 4px" }}>{title}</h1>
        {agent && <p style={{ color: "var(--text-muted)", fontSize: 13, margin: "0 0 20px" }}>{agent.model}</p>}
        {body}
      </div>
      {pair && (
        <Modal title={tc("title")} width={900} onClose={() => setPair(null)}>
          {comparison.data ? <CompareRuns comparison={comparison.data} /> : <Skeleton height={160} />}
        </Modal>
      )}
      {openRunId && (
        <Modal title={trd("title")} width={900} onClose={() => setOpenRunId(null)}>
          {detail.data ? <RunDetail detail={detail.data} /> : <Skeleton height={160} />}
        </Modal>
      )}
    </AppShell>
  );
}
