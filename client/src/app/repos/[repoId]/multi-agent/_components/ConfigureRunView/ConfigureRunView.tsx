/* ConfigureRunView — pick a pull request and up to 5 agents, see the estimate,
   start a multi-run. The chosen PR lives in the URL (?pr=<number>). */
"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, EmptyState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import { MAX_AGENTS, defaultAgentIds, estimateTotals, toggleAgentId } from "@/lib/agent-selection";
import { formatUsd } from "@/lib/format-cost";
import { formatSeconds } from "@/lib/format-duration";
import { useAgents, usePulls } from "@/lib/hooks";
import { useAgentEstimates, useMultiAgentRun, useStartMultiAgentRun } from "@/lib/hooks/reviews";
import { useRepoNotFound } from "@/lib/repo-context";
import { AgentList } from "./AgentList";
import { PrSelect } from "./PrSelect";
import { RecentRuns } from "./RecentRuns";
import { s } from "./styles";

export function ConfigureRunView({ repoId, prNumber }: { repoId: string; prNumber: number | null }) {
  const t = useTranslations("runs");
  const tp = useTranslations("prReview.runReview");
  const router = useRouter();
  const repoNotFound = useRepoNotFound(repoId);

  const { data: pulls, isLoading: pullsLoading } = usePulls(repoId);
  const { data: agents } = useAgents();
  const { data: estimates } = useAgentEstimates();
  const pr = pulls?.find((p) => p.number === prNumber) ?? null;
  const prId = pr?.id ?? null;
  // The URL names a PR, but the list that resolves it is still loading.
  const prPending = pullsLoading && prNumber != null;
  const { data: latest } = useMultiAgentRun(prId);
  const start = useStartMultiAgentRun();

  // null = untouched, so the default selection applies as soon as agents load.
  const [picked, setPicked] = React.useState<string[] | null>(null);
  const ids = picked ?? defaultAgentIds(agents ?? []);
  const full = ids.length >= MAX_AGENTS;
  const totals = estimateTotals(ids, estimates ?? []);

  const basePath = `/repos/${repoId}/multi-agent`;
  const crumb = [{ label: t("page.crumb"), href: basePath }, { label: t("configure.crumb") }];

  const choosePr = (number: number) => {
    if (start.isPending) return;
    setPicked(null);
    start.reset();
    router.replace(`${basePath}?pr=${number}`);
  };
  const run = () => {
    if (!pr || !prId) return;
    start.mutate(
      { prId, agentIds: ids },
      { onSuccess: (res) => router.push(`${basePath}/${pr.number}?run=${res.id}`) },
    );
  };
  const totalLabel = (value: string | null, partial: boolean) => {
    if (value == null) return tp("noData");
    return partial ? t("partial", { value }) : value;
  };

  if (repoNotFound) {
    return (
      <AppShell crumb={crumb}>
        <RepoNotFound />
      </AppShell>
    );
  }

  return (
    <AppShell crumb={crumb}>
      <div style={s.page}>
        <h1 style={s.title}>{t("configure.title")}</h1>
        <p style={s.subtitle}>{t("configure.subtitle")}</p>

        <section style={s.step}>
          <div style={s.stepHead}>
            <span style={s.stepNumber(true)}>1</span>
            <h2 style={s.stepTitle(true)}>{t("configure.stepPr")}</h2>
          </div>
          <div style={s.stepBody}>
            <div style={s.prRow}>
              <PrSelect repoId={repoId} selected={pr} onSelect={choosePr} />
              {pr && latest?.run && (
                <Link href={`${basePath}/${pr.number}`} style={s.link}>
                  {t("configure.viewLatest")}
                </Link>
              )}
            </div>
          </div>
        </section>

        <section style={s.step}>
          <div style={s.stepHead}>
            <span style={s.stepNumber(!!pr)}>2</span>
            <h2 style={s.stepTitle(!!pr)}>{t("configure.stepAgents")}</h2>
            {pr && (
              <div style={s.stepActions}>
                <button type="button" style={s.linkButton} onClick={() => setPicked(defaultAgentIds(agents ?? []))}>
                  {t("configure.selectAll")}
                </button>
                <button type="button" style={s.linkButton} onClick={() => setPicked([])}>
                  {tp("clear")}
                </button>
              </div>
            )}
          </div>
          <div style={s.stepBody}>
            {pr && <AgentList ids={ids} onToggle={(agentId) => setPicked(toggleAgentId(ids, agentId))} />}
            {!pr && prPending && <Skeleton height={180} />}
            {!pr && !prPending && (
              <div style={s.emptyBox}>
                <EmptyState
                  icon="GitPullRequest"
                  title={t("configure.pickFirstTitle")}
                  body={t("configure.pickFirstBody")}
                />
              </div>
            )}

            {pr && full && <p style={s.muted}>{tp("maxHint", { max: MAX_AGENTS })}</p>}
            <div style={s.runRow}>
              <Button
                kind="primary"
                icon="Users"
                disabled={!pr || ids.length === 0}
                loading={start.isPending}
                onClick={run}
              >
                {tp("runMulti", { count: ids.length })}
              </Button>
              {pr && ids.length > 0 && (
                <span className="mono" style={s.total}>
                  {t("configure.total", {
                    duration: totalLabel(
                      totals.durationMs == null ? null : formatSeconds(totals.durationMs),
                      totals.durationPartial,
                    ),
                    cost: totalLabel(totals.costUsd == null ? null : formatUsd(totals.costUsd), totals.costPartial),
                  })}
                </span>
              )}
            </div>
            {start.isError && (
              <p role="alert" style={s.error}>
                {start.error.message}
              </p>
            )}
          </div>
        </section>

        <RecentRuns repoId={repoId} />
      </div>
    </AppShell>
  );
}
