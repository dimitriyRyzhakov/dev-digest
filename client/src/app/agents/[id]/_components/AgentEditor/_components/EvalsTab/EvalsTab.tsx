/* EvalsTab — agent eval cases, run-all, latest metrics, history, compare, run detail. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Modal, Skeleton, ErrorState } from "@devdigest/ui";
import type { AgentEvalCase, AgentEvalRun } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import {
  useEvalCases,
  useEvalRuns,
  useEvalRun,
  useEvalComparison,
  useStartEvalRun,
  useDeleteEvalCase,
} from "@/lib/hooks/evals";
import { EvalCaseEditor } from "@/components/EvalCaseEditor/EvalCaseEditor";
import { MetricCards } from "@/components/eval/MetricCards";
import { RunHistory } from "@/components/eval/RunHistory";
import { CompareRuns } from "@/components/eval/CompareRuns";
import { RunDetail } from "@/components/eval/RunDetail";
import { activeRun, countKind, latestRunView } from "./helpers";

type EditorState = { mode: "create" } | { mode: "edit"; item: AgentEvalCase } | null;

export function EvalsTab({ agentId, agentName }: { agentId: string; agentName: string }) {
  const t = useTranslations("eval.evalsTab");
  const tEval = useTranslations("eval");
  const casesQ = useEvalCases(agentId);
  const runsQ = useEvalRuns(agentId);
  const start = useStartEvalRun();
  const del = useDeleteEvalCase();

  const [editor, setEditor] = React.useState<EditorState>(null);
  const [pair, setPair] = React.useState<[string, string] | null>(null);
  const [detailId, setDetailId] = React.useState<string | null>(null);

  const comparisonQ = useEvalComparison(pair?.[0], pair?.[1]);
  const detailQ = useEvalRun(detailId ?? undefined);

  const agents = React.useMemo(() => [{ id: agentId, name: agentName }], [agentId, agentName]);

  if (casesQ.isLoading || runsQ.isLoading) {
    return (
      <div style={{ padding: 24 }}>
        <Skeleton height={120} />
      </div>
    );
  }
  if (casesQ.isError || runsQ.isError) {
    return (
      <ErrorState
        title={t("loadingCases")}
        body=""
        onRetry={() => {
          void casesQ.refetch();
          void runsQ.refetch();
        }}
      />
    );
  }

  const cases = casesQ.data?.cases ?? [];
  const runs = runsQ.data ?? [];
  const active = activeRun(runs);
  const { latest, deltas } = latestRunView(runs);
  const noCases = cases.length === 0;
  const runDisabled = noCases || !!active || start.isPending;
  const conflict = start.error instanceof ApiError && start.error.status === 409;

  return (
    <div style={{ padding: 24, display: "flex", flexDirection: "column", gap: 24 }}>
      <section aria-label={t("metricsTitle")}>
        <h3 style={{ margin: "0 0 4px", fontSize: 14, fontWeight: 600 }}>{t("latestHeading")}</h3>
        <p style={{ margin: "0 0 10px", fontSize: 12, color: "var(--text-muted)" }}>{t("metricsSubtitle")}</p>
        {latest ? (
          <MetricCards run={latest} deltas={deltas} />
        ) : (
          <p style={{ fontSize: 13, color: "var(--text-muted)" }}>{t("noCompleted")}</p>
        )}
      </section>

      <section aria-label={t("casesHeading")}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
          <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600, flex: 1 }}>{t("casesHeading")}</h3>
          <Button size="sm" icon="Plus" onClick={() => setEditor({ mode: "create" })}>
            {t("newCase")}
          </Button>
          <Button
            kind="primary"
            size="sm"
            icon="Play"
            disabled={runDisabled}
            onClick={() => start.mutate({ agentId })}
          >
            {active ? t("running") : t("runAll")}
          </Button>
        </div>
        {noCases && (
          <p role="note" style={{ fontSize: 12, color: "var(--text-muted)" }}>
            {t("runDisabledEmpty")}
          </p>
        )}
        {active && (
          <p role="status" style={{ fontSize: 12, color: "var(--text-muted)" }}>
            {t("activeRun")} · {t("progress", { done: active.progress.done, total: active.progress.total })}
          </p>
        )}
        {conflict && (
          <p role="alert" style={{ fontSize: 12, color: "var(--crit)" }}>
            {t("runConflict")}
          </p>
        )}
        {noCases ? (
          <p style={{ fontSize: 13, color: "var(--text-muted)" }}>{t("emptyCases")}</p>
        ) : (
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
            {cases.map((c) => (
              <li
                key={c.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  padding: "8px 12px",
                  border: "1px solid var(--border)",
                  borderRadius: 8,
                  fontSize: 13,
                }}
              >
                <button
                  type="button"
                  onClick={() => setEditor({ mode: "edit", item: c })}
                  style={{ flex: 1, textAlign: "left", background: "none", border: 0, cursor: "pointer", color: "inherit", fontWeight: 600 }}
                >
                  {c.name}
                </button>
                <span style={{ color: "var(--text-muted)" }}>
                  {t("mustFindCount", { count: countKind(c, "must_find") })} ·{" "}
                  {t("mustNotFlagCount", { count: countKind(c, "must_not_flag") })}
                </span>
                <span>{t(`lastOutcome.${c.last_outcome ?? "never_run"}`)}</span>
                <Button
                  size="sm"
                  kind="ghost"
                  disabled={del.isPending}
                  onClick={() => del.mutate({ id: c.id, agentId })}
                >
                  {t("delete")}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <RunHistory
        runs={runs}
        onCompare={(a: AgentEvalRun, b: AgentEvalRun) => setPair([a.id, b.id])}
        onOpenRun={(r: AgentEvalRun) => setDetailId(r.id)}
      />

      {editor && (
        <EvalCaseEditor
          mode={editor.mode}
          initial={editor.mode === "edit" ? editor.item : undefined}
          agentId={agentId}
          agents={agents}
          onClose={() => setEditor(null)}
          onSaved={() => setEditor(null)}
          existingCaseHref={(id) => `/eval/cases/${id}`}
        />
      )}
      {pair && (
        <Modal width={960} title={tEval("compare.title")} onClose={() => setPair(null)}>
          {comparisonQ.data ? <CompareRuns comparison={comparisonQ.data} /> : <Skeleton height={160} />}
        </Modal>
      )}
      {detailId && (
        <Modal width={960} title={tEval("runDetail.title")} onClose={() => setDetailId(null)}>
          {detailQ.data ? <RunDetail detail={detailQ.data} /> : <Skeleton height={160} />}
        </Modal>
      )}
    </div>
  );
}
