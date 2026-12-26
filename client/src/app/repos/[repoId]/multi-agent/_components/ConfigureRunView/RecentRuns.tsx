/* RecentRuns — history on Configure run: the repo's latest multi-runs, each a
   link to its saved results. Hidden while there is none. */
"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { ErrorState, SectionLabel } from "@devdigest/ui";
import { formatUsd } from "@/lib/format-cost";
import { useMultiAgentHistory } from "@/lib/hooks/reviews";
import { HISTORY_COLOR } from "../../helpers";
import { s } from "./styles";

export function RecentRuns({ repoId }: { repoId: string }) {
  const t = useTranslations("runs.history");
  const { data: runs, isError, refetch } = useMultiAgentHistory(repoId);

  if (!runs && isError) return <ErrorState title={t("loadErrorTitle")} onRetry={() => refetch()} />;
  if (!runs || runs.length === 0) return null;
  return (
    <section style={s.history}>
      <SectionLabel icon="History">{t("title")}</SectionLabel>
      <div style={s.historyList}>
        {runs.map((run) => (
          <Link
            key={run.id}
            href={`/repos/${repoId}/multi-agent/${run.pr_number}?run=${run.id}`}
            style={s.historyRow}
          >
            <span className="mono" style={s.historyMuted}>
              {new Date(run.ran_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
            </span>
            <span style={s.historyTitle}>
              #{run.pr_number} {run.pr_title}
            </span>
            <span style={s.historyMuted}>{t("agents", { count: run.agent_count })}</span>
            <span style={{ ...s.historyStatus, color: HISTORY_COLOR[run.status] }}>{t(`status.${run.status}`)}</span>
            <span className="mono" style={s.historyMuted}>
              {formatUsd(run.total_cost_usd)}
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
