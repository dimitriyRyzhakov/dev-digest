/* ProjectDocsGate — the shared states of both Context tabs before the picker
   can show: no active repo → "select a repo"; doc list loading / load error;
   repo not cloned → NotClonedState. Otherwise renders `children` with the
   active repo id and its scanned docs (a never-scanned repo has none). */
"use client";

import type React from "react";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import type { ProjectDoc } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { useProjectDocs } from "@/lib/hooks/project-context";
import { NotClonedState } from "../NotClonedState";

export function ProjectDocsGate({
  repoId,
  children,
}: {
  repoId: string | null;
  children: (repoId: string, docs: ProjectDoc[]) => React.ReactNode;
}) {
  const t = useTranslations("context");
  const docs = useProjectDocs(repoId);

  if (!repoId) return <EmptyState icon="GitBranch" title={t("noRepo.title")} body={t("noRepo.body")} />;
  if (docs.isLoading) return <Skeleton height={160} />;
  if (!docs.data) {
    return (
      <ErrorState
        title={t("loadError")}
        body={docs.error instanceof ApiError ? docs.error.message : undefined}
        onRetry={() => docs.refetch()}
      />
    );
  }
  if (docs.data.state === "not_cloned") return <NotClonedState repoId={repoId} onRefreshed={() => docs.refetch()} />;
  return <>{children(repoId, docs.data.docs)}</>;
}

export default ProjectDocsGate;
