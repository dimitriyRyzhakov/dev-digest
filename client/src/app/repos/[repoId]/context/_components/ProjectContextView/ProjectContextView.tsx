/* ProjectContextView — /repos/:repoId/context. Left: the repo's scanned
   Markdown docs with Refresh (sync with the default branch + rescan); right:
   the selected doc's safe preview and its used-by counts. States: loading,
   load error + retry, not cloned, never scanned, empty scan, Refresh error
   (the previous list stays). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { NotClonedState } from "@/components/project-docs-picker";
import { RepoNotFound } from "@/components/repo-not-found";
import { ApiError } from "@/lib/api";
import { useProjectDocs, useRefreshProjectDocs } from "@/lib/hooks/project-context";
import { useActiveRepo, useRepoNotFound } from "@/lib/repo-context";
import { DocList } from "../DocList";
import { DocPreviewPane } from "../DocPreviewPane";
import { s } from "./styles";

export function ProjectContextView({ repoId }: { repoId: string }) {
  const t = useTranslations("context");
  const { repos } = useActiveRepo();
  const repoNotFound = useRepoNotFound(repoId);
  const docs = useProjectDocs(repoId);
  const refresh = useRefreshProjectDocs(repoId);
  const [picked, setPicked] = React.useState<string | null>(null);

  const repoName = repos.find((r) => r.id === repoId)?.full_name;
  const crumb = [...(repoName ? [{ label: repoName }] : []), { label: t("crumb") }];

  if (repoNotFound) {
    return (
      <AppShell crumb={crumb}>
        <RepoNotFound />
      </AppShell>
    );
  }

  const list = docs.data;
  // A pick that vanished after a rescan falls back to "select a doc".
  const selected = picked && list?.docs.some((d) => d.path === picked) ? picked : null;
  const runRefresh = () => refresh.mutate();

  let content: React.ReactNode;
  if (docs.isLoading) {
    content = <Skeleton height={220} />;
  } else if (!list) {
    content = (
      <ErrorState
        title={t("loadError")}
        body={docs.error instanceof ApiError ? docs.error.message : undefined}
        onRetry={() => docs.refetch()}
      />
    );
  } else if (list.state === "not_cloned") {
    content = <NotClonedState repoId={repoId} onRefreshed={() => docs.refetch()} />;
  } else if (list.state === "never_scanned") {
    content = (
      <EmptyState
        icon="FileText"
        title={t("neverScanned.title")}
        body={t("neverScanned.body")}
        cta={t("neverScanned.cta")}
        onCta={runRefresh}
        ctaLoading={refresh.isPending}
      />
    );
  } else if (list.docs.length === 0) {
    content = <EmptyState icon="FileText" title={t("empty.title")} body={t("empty.body")} />;
  } else {
    content = <DocList list={list} selected={selected} onSelect={setPicked} />;
  }

  const showRefresh = list != null && list.state !== "not_cloned";
  const showPreview = list?.state === "ok" && list.docs.length > 0;

  return (
    <AppShell crumb={crumb}>
      <div style={s.frame}>
        <aside style={s.side(showPreview)}>
          <div style={s.sideHead}>
            <h1 style={s.heading}>{t("listHeading")}</h1>
            {showRefresh && (
              <Button
                kind="ghost"
                size="sm"
                icon="RefreshCw"
                aria-label={t("refreshLabel")}
                loading={refresh.isPending}
                disabled={refresh.isPending}
                onClick={runRefresh}
              >
                {refresh.isPending ? t("refreshing") : t("refresh")}
              </Button>
            )}
          </div>
          {refresh.isError && (
            <p role="alert" style={s.error}>
              {t("refreshFailed", { message: refresh.error.message })}
            </p>
          )}
          {content}
        </aside>
        {showPreview && list && (
          <section style={s.main}>
            <DocPreviewPane repoId={repoId} path={selected} usedBy={selected ? list.used_by[selected] : undefined} />
          </section>
        )}
      </div>
    </AppShell>
  );
}

export default ProjectContextView;
