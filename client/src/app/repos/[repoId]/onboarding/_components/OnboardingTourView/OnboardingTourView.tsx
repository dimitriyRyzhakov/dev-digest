/* OnboardingTourView — /repos/:repoId/onboarding (M5 Onboarding Tour). States:
   repo not found, loading, load error + retry (AC-54), not indexed + Resync
   (AC-45), generating without a tour (AC-46), no tour + Generate (AC-44), and
   the stored tour (TourDocument). The tour query polls while a job runs, so a
   reload during generation picks the result up (AC-47). */
"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import type { OnboardingTourState } from "@devdigest/shared";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import { useGenerateTour, useOnboardingTour } from "@/lib/hooks/onboarding";
import { useActiveRepo, useRepoNotFound } from "@/lib/repo-context";
import { NotIndexedState } from "../NotIndexedState";
import { repoShortName } from "./helpers";
import { TourDocument } from "./TourDocument";
import { s } from "./styles";

export function OnboardingTourView({ repoId }: { repoId: string }) {
  const t = useTranslations("onboarding");
  const { repos } = useActiveRepo();
  const repoNotFound = useRepoNotFound(repoId);
  const query = useOnboardingTour(repoId);
  const generate = useGenerateTour(repoId);

  const fullName = repos.find((r) => r.id === repoId)?.full_name ?? null;
  const crumb = [...(fullName ? [{ label: fullName }] : []), { label: t("crumb") }];
  const runGenerate = () => generate.mutate();
  const data = query.data;

  let content: ReactNode;
  if (repoNotFound) {
    content = <RepoNotFound />;
  } else if (query.isLoading) {
    content = <Skeleton height={220} />;
  } else if (!data) {
    content = (
      <ErrorState title={t("states.loadError")} body={query.error?.message} onRetry={() => query.refetch()} />
    );
  } else if (data.tour) {
    content = (
      <TourDocument
        state={data}
        tour={data.tour}
        name={fullName ? repoShortName(fullName) : t("crumb")}
        repoFullName={fullName}
        onRegenerate={runGenerate}
        pending={generate.isPending}
      />
    );
  } else {
    content = <NoTour state={data} repoId={repoId} onGenerate={runGenerate} pending={generate.isPending} onIndexed={() => query.refetch()} />;
  }

  return (
    <AppShell crumb={crumb}>
      <div style={s.page}>
        {generate.isError && (
          <p role="alert" style={s.error}>
            {t("generateError", { message: generate.error.message })}
          </p>
        )}
        {content}
      </div>
    </AppShell>
  );
}

interface NoTourProps {
  state: OnboardingTourState;
  repoId: string;
  onGenerate: () => void;
  pending: boolean;
  onIndexed: () => void;
}

/** No stored tour: not indexed (AC-45), generating (AC-46) or empty with Generate (AC-44). */
function NoTour({ state, repoId, onGenerate, pending, onIndexed }: NoTourProps) {
  const t = useTranslations("onboarding");
  if (!state.index.indexed) return <NotIndexedState repoId={repoId} onIndexed={onIndexed} />;
  if (state.generation.running) {
    return <EmptyState icon="RefreshCw" title={t("states.generating.title")} body={t("states.generating.body")} />;
  }
  return (
    <EmptyState
      icon="Sparkles"
      title={t("states.empty.title")}
      body={t("states.empty.body")}
      cta={t("actions.generate")}
      onCta={onGenerate}
      ctaLoading={pending}
    />
  );
}

export default OnboardingTourView;
