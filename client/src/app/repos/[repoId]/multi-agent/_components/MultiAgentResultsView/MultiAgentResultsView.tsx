/* MultiAgentResultsView — one multi-run of a PR: every agent side by side
   (Columns) or one at a time (Tabs), where they disagree, and each agent's log /
   trace drawer. The run and the mode live in the URL (?run, ?mode=tabs). */
"use client";

import React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, Icon, Tabs } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import { RunTraceDrawer } from "@/components/run-trace-drawer";
import { NO_DATA, formatUsd } from "@/lib/format-cost";
import { formatSeconds } from "@/lib/format-duration";
import { useAgents, usePrIdByNumber, usePulls } from "@/lib/hooks";
import { useMultiAgentRun } from "@/lib/hooks/reviews";
import { useActiveRepo, useRepoNotFound } from "@/lib/repo-context";
import { agentColor, runTotals } from "../../helpers";
import { AgentColumnCard } from "../AgentColumnCard";
import { AgentTabPanel } from "../AgentTabPanel";
import { ConfigureRunView } from "../ConfigureRunView";
import { DisagreementBlock } from "../DisagreementBlock";
import { RunPlaceholder } from "./RunPlaceholder";
import { s } from "./styles";

const MODES = ["columns", "tabs"] as const;

export function MultiAgentResultsView({ repoId, number }: { repoId: string; number: number }) {
  const t = useTranslations("runs");
  const router = useRouter();
  const search = useSearchParams();
  const { activeRepo } = useActiveRepo();
  const repoNotFound = useRepoNotFound(repoId);

  const { prId, isLoading: pullsLoading } = usePrIdByNumber(repoId, number);
  const { data: pulls } = usePulls(repoId);
  const { data: agents } = useAgents();
  const pr = pulls?.find((p) => p.number === number);
  const { data, error, refetch } = useMultiAgentRun(prId, search.get("run"));

  const [tabRunId, setTabRunId] = React.useState<string | null>(null);
  const [traceRunId, setTraceRunId] = React.useState<string | null>(null);

  const basePath = `/repos/${repoId}/multi-agent`;
  const mode = search.get("mode") === "tabs" ? "tabs" : "columns";
  const setMode = (next: (typeof MODES)[number]) => {
    const params = new URLSearchParams(search.toString());
    params.set("mode", next);
    router.replace(`${basePath}/${number}?${params}`);
  };
  const crumb = [
    { label: t("page.crumb"), href: basePath },
    { label: `#${number}`, mono: true },
  ];

  if (repoNotFound) {
    return (
      <AppShell crumb={crumb}>
        <RepoNotFound />
      </AppShell>
    );
  }

  // The PR has no multi-run yet → configure the first one.
  if (data && !data.run) return <ConfigureRunView repoId={repoId} prNumber={number} />;

  if (!data?.run) {
    return (
      <AppShell crumb={crumb}>
        <RunPlaceholder number={number} prMissing={!pullsLoading && !prId} error={error} onRetry={() => refetch()} />
      </AppShell>
    );
  }

  const run = data.run;
  const { columns } = run;
  const selectedIndex = Math.max(0, columns.findIndex((c) => c.run_id === tabRunId));
  const selected = columns[selectedIndex];
  const traced = columns.find((c) => c.run_id === traceRunId);
  // Same colour as on Configure run: position in the agents list. A deleted agent uses its column position.
  const colorOf = (i: number) => {
    const listIndex = agents?.findIndex((a) => a.id === columns[i]?.agent_id) ?? -1;
    return agentColor(listIndex === -1 ? i : listIndex);
  };
  const { durationKnown, costPartial } = runTotals(run);
  const cost = formatUsd(run.total_cost_usd);

  return (
    <AppShell crumb={crumb}>
      <header style={s.header}>
        <div style={s.headerRow}>
          <Button size="sm" icon="Settings" onClick={() => router.push(`${basePath}?pr=${number}`)}>
            {t("configure.crumb")}
          </Button>
          <h1 style={s.title}>{t("page.title")}</h1>
          <span style={s.muted}>{t("page.subtitle", { count: run.agent_count })}</span>
          <div role="group" aria-label={t("page.viewLabel")} style={s.modes}>
            {MODES.map((m) => (
              <Button
                key={m}
                kind="tertiary"
                size="sm"
                active={mode === m}
                aria-pressed={mode === m}
                onClick={() => setMode(m)}
              >
                {t(`page.view.${m}`)}
              </Button>
            ))}
          </div>
        </div>
        <div style={s.headerRow}>
          <span className="mono" style={s.muted}>
            #{number}
          </span>
          <span style={s.prTitle}>{pr?.title}</span>
          <span style={s.meta}>
            <Icon.Cpu size={13} style={s.metaIcon} />
            {t("page.meta", {
              count: run.agent_count,
              duration: durationKnown ? formatSeconds(run.total_duration_ms) : NO_DATA,
              cost: costPartial ? t("partial", { value: cost }) : cost,
            })}
          </span>
        </div>
      </header>

      {mode === "tabs" && (
        <Tabs
          value={selected?.run_id ?? ""}
          onChange={setTabRunId}
          tabs={columns.map((c) => ({
            key: c.run_id,
            label: c.agent_name ?? t("deletedAgent"),
            icon: "Users",
            count: c.score ?? undefined,
          }))}
        />
      )}

      <div style={s.body}>
        {mode === "columns" ? (
          <div style={s.columns}>
            {columns.map((c, i) => (
              <AgentColumnCard
                key={c.run_id}
                column={c}
                color={colorOf(i)}
                onOpenTrace={() => setTraceRunId(c.run_id)}
              />
            ))}
          </div>
        ) : (
          selected && (
            <AgentTabPanel
              key={selected.run_id}
              column={selected}
              color={colorOf(selectedIndex)}
              prId={run.pr_id}
              source={{ repoFullName: activeRepo?.full_name, headSha: pr?.head_sha }}
              onOpenTrace={() => setTraceRunId(selected.run_id)}
            />
          )
        )}
        <DisagreementBlock groups={run.conflicts} columns={columns} />
      </div>

      {traced && (
        <RunTraceDrawer
          key={traced.run_id}
          runId={traced.run_id}
          agentName={traced.agent_name ?? t("deletedAgent")}
          prNumber={number}
          findings={traced.findings}
          running={traced.status === "running"}
          onClose={() => setTraceRunId(null)}
        />
      )}
    </AppShell>
  );
}
