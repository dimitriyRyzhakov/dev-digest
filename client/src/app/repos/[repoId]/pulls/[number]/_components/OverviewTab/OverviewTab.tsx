"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel } from "@devdigest/ui";
import { usePrIntent } from "@/lib/hooks/reviews";
import { IntentCard } from "../IntentCard";
import { s } from "./styles";

interface OverviewTabProps {
  prId: string | null | undefined;
  prBody: string | null | undefined;
}

export function OverviewTab({ prId, prBody }: OverviewTabProps) {
  const t = useTranslations("prReview.detail");
  // M3 — intent derived by the review pre-step (or Recalculate); hidden until the first load settles.
  // On a load error the card still renders (empty state) so Recalculate stays reachable.
  const { data: intentData, isSuccess, isError } = usePrIntent(prId);
  return (
    <>
      {(isSuccess || isError) && prId && <IntentCard prId={prId} intent={intentData?.intent ?? null} />}
      {prBody && (
        <section>
          <SectionLabel icon="MessageSquare">{t("overviewDescription")}</SectionLabel>
          <div style={s.descriptionBox}>{prBody}</div>
        </section>
      )}
    </>
  );
}
