/* DocPreviewBody — one doc's text at the last scanned commit, rendered with
   DocMarkdown (escaped HTML, no remote loads). Loading, error + retry, and the
   422 "binary / over 64 KB" state. Used by the Project Context page and by the
   picker's preview modal. */
"use client";

import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@devdigest/ui";
import { ApiError } from "@/lib/api";
import { useProjectDocPreview } from "@/lib/hooks/project-context";
import { DocMarkdown } from "@/components/doc-markdown";

export function DocPreviewBody({ repoId, path }: { repoId: string; path: string }) {
  const t = useTranslations("context");
  const { data, isLoading, isError, error, refetch } = useProjectDocPreview(repoId, path);

  if (isLoading) return <Skeleton height={160} />;
  if (isError || !data) {
    const unpreviewable = error instanceof ApiError && error.status === 422;
    return (
      <ErrorState
        title={t("previewError")}
        body={unpreviewable ? t("previewUnavailable") : error instanceof ApiError ? error.message : undefined}
        onRetry={() => refetch()}
      />
    );
  }
  return <DocMarkdown>{data.text}</DocMarkdown>;
}

export default DocPreviewBody;
