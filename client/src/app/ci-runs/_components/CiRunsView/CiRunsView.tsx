/* /ci-runs — stored CI runs; opening the page and Refresh import new ones. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, SelectInput, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { CiImportErrors, CiRunsTable } from "@/components/ci-runs-table";
import { useAgents } from "@/lib/hooks/agents";
import { useCiImport, useCiRuns } from "@/lib/hooks/ci";
import { useRepos } from "@/lib/hooks/core";
import { s } from "./styles";

export function CiRunsView() {
  const t = useTranslations("ci.runs");
  const tp = useTranslations("ci.page");
  const [repo, setRepo] = React.useState("");
  const [agentId, setAgentId] = React.useState("");

  const { data: repos = [] } = useRepos();
  const { data: agents = [] } = useAgents();
  const ciImport = useCiImport();
  const { data: runs, isError, refetch } = useCiRuns({ repo, agentId });

  let body: React.ReactNode;
  if (runs && runs.length > 0) {
    body = <CiRunsTable runs={runs} />;
  } else if (runs) {
    const filtered = repo !== "" || agentId !== "";
    body = (
      <EmptyState
        icon="Workflow"
        title={filtered ? t("noMatchTitle") : t("emptyTitle")}
        body={filtered ? undefined : t("emptyBody")}
      />
    );
  } else if (isError) {
    body = <ErrorState title={t("loadError")} onRetry={() => void refetch()} />;
  } else {
    body = (
      <div aria-label={t("loading")}>
        <Skeleton height={160} />
      </div>
    );
  }

  return (
    <AppShell crumb={[{ label: tp("crumb") }]}>
      <div style={s.page}>
        <div style={s.header}>
          <div>
            <h1 style={s.title}>{t("title")}</h1>
            <p style={s.subtitle}>{t("subtitle")}</p>
          </div>
          <Button
            icon="RefreshCw"
            style={s.refresh}
            loading={ciImport.isFetching}
            onClick={() => void ciImport.refetch()}
          >
            {ciImport.isFetching ? t("refreshing") : t("refresh")}
          </Button>
        </div>
        <CiImportErrors error={ciImport.error} failures={ciImport.data?.failures} />
        <div style={s.filters}>
          <label style={s.filter}>
            <span style={s.filterLabel}>{t("filters.repo")}</span>
            <SelectInput
              value={repo}
              onChange={setRepo}
              options={[{ value: "", label: t("filters.allRepos") }, ...repos.map((r) => r.full_name)]}
            />
          </label>
          <label style={s.filter}>
            <span style={s.filterLabel}>{t("filters.agent")}</span>
            <SelectInput
              value={agentId}
              onChange={setAgentId}
              options={[
                { value: "", label: t("filters.allAgents") },
                ...agents.map((a) => ({ value: a.id, label: a.name })),
              ]}
            />
          </label>
        </div>
        {body}
      </div>
    </AppShell>
  );
}
