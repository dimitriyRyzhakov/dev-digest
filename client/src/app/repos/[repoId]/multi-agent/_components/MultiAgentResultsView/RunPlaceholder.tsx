/* RunPlaceholder — what the results page shows while it has no multi-run data:
   unknown PR, failed request, or loading. */
"use client";

import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@devdigest/ui";
import { s } from "./styles";

export function RunPlaceholder({
  number,
  prMissing,
  error,
  onRetry,
}: {
  number: number;
  prMissing: boolean;
  error: Error | null;
  onRetry: () => void;
}) {
  const t = useTranslations("runs.page");
  const tp = useTranslations("prReview.detail");
  if (prMissing) return <ErrorState fullScreen title={tp("loadErrorTitle")} body={tp("loadErrorBody", { number })} />;
  if (error) return <ErrorState fullScreen title={t("loadErrorTitle")} body={error.message} onRetry={onRetry} />;
  return (
    <div style={s.skeleton}>
      <Skeleton height={28} width={420} />
      <Skeleton height={260} />
    </div>
  );
}
