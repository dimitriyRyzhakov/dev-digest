"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel } from "@devdigest/ui";
import type { PrFile, ReviewRecord } from "@devdigest/shared";
import { usePrBrief, usePrIntent, usePrRuns } from "@/lib/hooks/reviews";
import { IntentCard } from "../IntentCard";
import { BlastCard } from "../BlastCard";
import { VerdictBanner, countBlockers } from "../VerdictBanner";
import { PrBriefCard } from "../PrBriefCard";
import { BriefRiskList } from "../BriefRiskList";
import { ReviewFocusList } from "../ReviewFocusList";
import type { BriefNav } from "../BriefFileRef";
import { s } from "./styles";

interface OverviewTabProps {
  prId: string | null | undefined;
  prBody: string | null | undefined;
  repoId: string;
  /** "owner/repo" for GitHub caller links; null until the repo is loaded. */
  repoFullName: string | null;
  headSha: string | null | undefined;
  /** Newest review of the PR (reviews come newest-first); null before the first review. */
  latestReview: ReviewRecord | null;
  /** PR Brief navigation: references to `files` open Files changed via `onOpenFile`. */
  briefNav: OverviewBriefNav;
}

interface OverviewBriefNav {
  /** The PR's changed files: brief references to these open Files changed. */
  files: PrFile[];
  /** Open Files changed on a file (and line) — brief risk / focus click. */
  onOpenFile: (file: string, line: number | null) => void;
}

/** Verdict of the latest review — same props mapping as ReviewRunAccordion. */
function LatestVerdict({ review, prId }: { review: ReviewRecord; prId: string | null | undefined }) {
  const { data: prRuns } = usePrRuns(prId);
  if (!review.verdict) return null;
  const run = prRuns?.find((r) => r.run_id === review.run_id) ?? null;
  const blockers = countBlockers(review.findings);
  return (
    <VerdictBanner
      verdict={review.verdict}
      summary={review.summary}
      score={review.score}
      findingsCount={review.findings.length}
      blockers={blockers}
      agentName={review.agent_name}
      cost={run ? { costUsd: run.cost_usd, tokensIn: run.tokens_in, tokensOut: run.tokens_out } : null}
    />
  );
}

export function OverviewTab({
  prId,
  prBody,
  repoId,
  repoFullName,
  headSha,
  latestReview,
  briefNav,
}: OverviewTabProps) {
  const t = useTranslations("prReview.detail");
  // M3 — intent derived by the review pre-step (or Recalculate); hidden until the first load settles.
  // On a load error the card still renders (empty state) so Recalculate stays reachable.
  const { data: intentData, isSuccess, isError } = usePrIntent(prId);
  const showIntent = isSuccess || isError;
  // M5 — stored PR Brief (DB only; generated on demand from PrBriefCard).
  const briefQuery = usePrBrief(prId);
  const brief = briefQuery.data?.brief ?? null;
  const nav: BriefNav = {
    prFiles: new Set(briefNav.files.map((f) => f.path)),
    repoFullName,
    headSha,
    onOpenFile: briefNav.onOpenFile,
  };
  const riskList = brief ? <BriefRiskList risks={brief.risks} nav={nav} /> : null;
  const verdict = latestReview &&<LatestVerdict review={latestReview} prId={prId} />;

  return (
    <div style={s.root}>
      {prId ? (
        <PrBriefCard prId={prId} brief={brief} loading={briefQuery.isLoading} headSha={headSha}>
          {verdict}
        </PrBriefCard>
      ) : (
        verdict
      )}
      {prId && (
        <div style={s.columns}>
          {/* Brief Risk areas sit inside the Intent card under a divider (design 1/3);
              a standalone card only until the intent query settles. */}
          {showIntent ? (
            <div style={s.column}>
              <IntentCard prId={prId} intent={intentData?.intent ?? null}>
                {riskList}
              </IntentCard>
            </div>
          ) : (
            riskList && <div style={s.riskCard}>{riskList}</div>
          )}
          {/* M4 — blast radius from the repo-intel index (no model call). */}
          <div style={s.column}>
            <BlastCard prId={prId} repoId={repoId} repoFullName={repoFullName} headSha={headSha} />
          </div>
        </div>
      )}
      {brief && <ReviewFocusList items={brief.review_focus} nav={nav} />}
      {prBody && (
        <section>
          <SectionLabel icon="MessageSquare">{t("overviewDescription")}</SectionLabel>
          <div style={s.descriptionBox}>{prBody}</div>
        </section>
      )}
    </div>
  );
}
