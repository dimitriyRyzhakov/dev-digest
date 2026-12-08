/* PrBriefCard — the PR Brief block on Overview (M5): header, the latest
   verdict (children slot), the stored brief's summary, missing inputs and
   model · cost · tokens, a stale marker, Generate / refresh actions, the
   failure reason with Try again, and a skeleton while the first brief
   generates. Risk areas and Review focus render in their own lists
   (OverviewTab places them). Brief text is model output: plain text only. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Icon, Skeleton } from "@devdigest/ui";
import type { PrBrief } from "@devdigest/shared";
import { useBriefGenerating, useGenerateBrief } from "@/lib/hooks/reviews";
import { SKELETON_LINES } from "./constants";
import { failureReason, isStale, metaValues, shortSha } from "./helpers";
import { s } from "./styles";

interface PrBriefCardProps {
  prId: string;
  /** Stored brief; null when none is stored yet. */
  brief: PrBrief | null;
  /** The stored brief is still loading. */
  loading: boolean;
  /** PR's current head SHA, for the stale marker. */
  headSha: string | null | undefined;
  /** Verdict banner of the latest review, shown above the summary (AC-37). */
  children?: React.ReactNode;
}

export function PrBriefCard({ prId, brief, loading, headSha, children }: PrBriefCardProps) {
  const t = useTranslations("brief");
  const generate = useGenerateBrief(prId);
  const generating = useBriefGenerating(prId);
  const run = () => generate.mutate();
  const reason = generate.isError ? failureReason(generate.error) : null;

  return (
    <section style={s.root} aria-label={t("title")} aria-busy={generating || undefined}>
      {/* Section title above the card, as the design's other Overview sections. */}
      <div style={s.label}>
        <Icon.FileText size={13} />
        {t("title")}
      </div>
      <div style={s.card}>
        {(children || brief) && (
          <div style={s.top}>
            <div style={s.topMain}>{children}</div>
            {brief && (
              <div style={s.headerRight}>
                {isStale(brief, headSha) && (
                  <span style={s.stale}>
                    <Icon.GitCommit size={13} />
                    {t("staleFor", { sha: shortSha(brief.head_sha) })}
                  </span>
                )}
                <Button
                  kind="ghost"
                  size="sm"
                  icon="RefreshCw"
                  loading={generating}
                  disabled={generating}
                  aria-label={t("refresh")}
                  title={t("refresh")}
                  onClick={run}
                />
              </div>
            )}
          </div>
        )}

        <BriefBody brief={brief} loading={loading} generating={generating} onGenerate={run} />

        {generate.isError && (
          <div role="alert" style={s.error}>
            <Icon.AlertTriangle size={14} />
            <span style={s.errorText}>{reason ? t("failed", { reason }) : t("failedGeneric")}</span>
            <Button kind="secondary" size="sm" disabled={generating} onClick={run}>
              {t("tryAgain")}
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}

function BriefBody({
  brief,
  loading,
  generating,
  onGenerate,
}: {
  brief: PrBrief | null;
  loading: boolean;
  generating: boolean;
  onGenerate: () => void;
}) {
  const t = useTranslations("brief");
  if (loading || (generating && !brief)) {
    return (
      <div style={s.skeleton} data-testid="brief-skeleton" role="status" aria-label={generating ? t("generating") : undefined}>
        {SKELETON_LINES.map((w) => (
          <Skeleton key={w} width={w} height={13} />
        ))}
      </div>
    );
  }
  if (!brief) {
    return (
      <div style={s.empty}>
        <p style={s.emptyHint}>{t("emptyHint")}</p>
        <Button kind="primary" size="sm" icon="Sparkles" disabled={generating} onClick={onGenerate}>
          {t("generate")}
        </Button>
      </div>
    );
  }
  return (
    <>
      {brief.summary && <p style={s.summary}>{brief.summary}</p>}
      {brief.missing_inputs.length > 0 && (
        <div style={s.missing} data-testid="brief-missing">
          <span>{t("missingLabel")}</span>
          {brief.missing_inputs.map((m) => (
            <span key={m} style={s.missingItem}>
              {t(`missing.${m}`)}
            </span>
          ))}
        </div>
      )}
      <span className="tnum" style={s.meta} data-testid="brief-meta">
        {t("meta", metaValues(brief))}
      </span>
    </>
  );
}
