/* BlastCard — the PR's blast radius (M4) on Overview: header stats, a Tree |
   Graph toggle, a degraded-index badge with Resync, the empty / loading / error
   states and the prior PRs touching the same files. Data comes from the
   repo-intel index (no model call). Names / paths are repo content: plain text only. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Icon, Skeleton } from "@devdigest/ui";
import { usePrBlast, usePrRunsRefresh } from "@/lib/hooks/reviews";
import { useResyncRepoIntel } from "@/lib/hooks/repo-intel";
import type { BlastDegradedReason, BlastRadius } from "@/lib/types";
import { BlastTree } from "../BlastTree";
import { BlastGraph } from "../BlastGraph";
import { PriorPrs } from "../PriorPrs";
import { BLAST_VIEWS, DEGRADED_TONE, SKELETON_LINES, STAT_ITEMS, type BlastView } from "./constants";
import { blastStats, symbolsWithoutCallers } from "./helpers";
import { s } from "./styles";

interface BlastCardProps {
  prId: string;
  repoId: string;
  repoFullName: string | null;
  headSha: string | null | undefined;
}

export function BlastCard({ prId, repoId, repoFullName, headSha }: BlastCardProps) {
  const t = useTranslations("blast");
  const { data, isLoading, isError } = usePrBlast(prId);
  const [view, setView] = React.useState<BlastView>("tree");

  return (
    <section style={s.card} aria-label={t("title")}>
      <div style={s.header}>
        <div style={s.title}>
          <Icon.Workflow size={13} />
          {t("title")}
        </div>
        {data && <BlastStatsRow blast={data} />}
        <div style={s.toggle} role="group" aria-label={t("view.label")}>
          {BLAST_VIEWS.map((v) => (
            <Button key={v} kind="ghost" size="sm" active={view === v} aria-pressed={view === v} onClick={() => setView(v)}>
              {t(`view.${v}`)}
            </Button>
          ))}
        </div>
      </div>
      {data?.degraded && <DegradedNotice prId={prId} repoId={repoId} reason={data.reason ?? "no_data"} />}
      {isLoading && <BlastSkeleton />}
      {isError && <p style={s.muted}>{t("error")}</p>}
      {data && <BlastBody blast={data} view={view} repoFullName={repoFullName} headSha={headSha} />}
      <PriorPrs prId={prId} />
    </section>
  );
}

function BlastStatsRow({ blast }: { blast: BlastRadius }) {
  const t = useTranslations("blast");
  const stats = blastStats(blast);
  return (
    <div style={s.stats} data-testid="blast-stats">
      {STAT_ITEMS.map(({ key, icon }) => {
        const SIcon = Icon[icon];
        return (
          <span key={key} style={s.stat}>
            <SIcon size={13} />
            <span style={s.statValue}>{stats[key]}</span>
            {t(`stat.${key}`, { count: stats[key] })}
          </span>
        );
      })}
    </div>
  );
}

function BlastBody({
  blast,
  view,
  repoFullName,
  headSha,
}: {
  blast: BlastRadius;
  view: BlastView;
  repoFullName: string | null;
  headSha: string | null | undefined;
}) {
  const t = useTranslations("blast");
  if (blast.downstream.length === 0) {
    return <p style={s.muted}>{t("noDownstream", { count: blast.changed_symbols.length })}</p>;
  }
  if (view === "graph") return <BlastGraph downstream={blast.downstream} />;
  return (
    <BlastTree
      downstream={blast.downstream}
      uncalled={symbolsWithoutCallers(blast)}
      repoFullName={repoFullName}
      headSha={headSha}
    />
  );
}

/** Warning badge with the reason + Resync (re-index); on success the blast query is refetched. */
function DegradedNotice({ prId, repoId, reason }: { prId: string; repoId: string; reason: BlastDegradedReason }) {
  const t = useTranslations("blast");
  const refresh = usePrRunsRefresh(prId);
  const { mutate, isPending } = useResyncRepoIntel(repoId);
  return (
    <div style={s.degraded} role="note">
      <Badge color={DEGRADED_TONE.c} bg={DEGRADED_TONE.bg} icon="AlertTriangle">
        {t(`degraded.${reason}`)}
      </Badge>
      <Button
        kind="tertiary"
        size="sm"
        icon="RefreshCw"
        loading={isPending}
        disabled={isPending}
        title={t("resyncTitle")}
        onClick={() => mutate(undefined, { onSuccess: refresh.blast })}
      >
        {isPending ? t("resyncing") : t("resync")}
      </Button>
    </div>
  );
}

function BlastSkeleton() {
  return (
    <div style={s.skeleton} aria-busy="true">
      {SKELETON_LINES.map((line) => (
        <Skeleton key={line.id} height={14} width={line.width} />
      ))}
    </div>
  );
}
