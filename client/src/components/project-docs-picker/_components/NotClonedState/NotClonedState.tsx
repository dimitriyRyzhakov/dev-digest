/* NotClonedState — "repo not cloned yet" with a Refresh that starts the clone
   (POST /repos/:id/refresh, a background job) and then re-fetches the doc list
   through `onRefreshed`. Shared by the Project Context page and both Context tabs. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { EmptyState } from "@devdigest/ui";
import { useRefreshRepo } from "@/lib/hooks/core";
import { s } from "../../styles";

export function NotClonedState({ repoId, onRefreshed }: { repoId: string; onRefreshed: () => void }) {
  const t = useTranslations("context");
  const clone = useRefreshRepo();
  const [started, setStarted] = React.useState(false);

  const run = () =>
    clone.mutate(repoId, {
      onSuccess: () => {
        setStarted(true);
        onRefreshed();
      },
    });

  return (
    <div>
      <EmptyState
        icon="GitBranch"
        title={t("notCloned.title")}
        body={t("notCloned.body")}
        cta={t("notCloned.cta")}
        onCta={run}
        ctaLoading={clone.isPending}
      />
      {started && (
        <p role="status" style={s.hint}>
          {t("cloneStarted")}
        </p>
      )}
      {clone.isError && (
        <p role="alert" style={s.warning}>
          {t("refreshFailed", { message: clone.error.message })}
        </p>
      )}
    </div>
  );
}

export default NotClonedState;
