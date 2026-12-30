/* CiTab — where the agent runs in CI, its CI gate and its CI run history. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, EmptyState, ErrorState, Icon, SelectInput, Skeleton } from "@devdigest/ui";
import type { Agent, CiFailOn } from "@devdigest/shared";
import { CiImportErrors, CiRunsTable } from "@/components/ci-runs-table";
import { useUpdateAgent } from "@/lib/hooks/agents";
import { useCiImport, useCiInstallations, useCiRuns } from "@/lib/hooks/ci";
import { useToast } from "@/lib/toast";
import { ExportWizard } from "./_components/ExportWizard";
import { InstallationRow } from "./InstallationRow";
import { CI_FAIL_ON_VALUES } from "./constants";
import { s } from "./styles";

export function CiTab({ agent }: { agent: Agent }) {
  const t = useTranslations("ci.ciTab");
  const tr = useTranslations("ci.runs");
  const toast = useToast();
  const [wizard, setWizard] = React.useState<"add" | "update" | null>(null);

  const ciImport = useCiImport();
  const { data: installations, isError, refetch } = useCiInstallations(agent.id);
  const runs = useCiRuns({ agentId: agent.id });
  const update = useUpdateAgent();

  const activeCount = installations?.filter((i) => i.state === "active").length ?? 0;
  const openAdd = () => setWizard("add");

  // A failed save is toasted globally; the select keeps showing the saved value.
  const saveFailOn = (value: string) =>
    update.mutate(
      { id: agent.id, patch: { ci_fail_on: value as CiFailOn } },
      { onSuccess: (data) => toast.success(t("failOnSaved", { version: data.version })) },
    );

  let list: React.ReactNode;
  if (installations && installations.length > 0) {
    list = (
      <div style={s.list}>
        {installations.map((i) => (
          <InstallationRow key={i.id} installation={i} agentVersion={agent.version} />
        ))}
        <button type="button" style={s.addRow} onClick={openAdd}>
          <Icon.Plus size={15} aria-hidden="true" />
          {t("addRepository")}
        </button>
      </div>
    );
  } else if (installations) {
    list = <EmptyState icon="Workflow" title={t("emptyTitle")} body={t("emptyBody")} cta={t("add")} onCta={openAdd} />;
  } else if (isError) {
    list = <ErrorState title={t("loadError")} onRetry={() => void refetch()} />;
  } else {
    list = (
      <div aria-label={t("loading")}>
        <Skeleton height={56} />
      </div>
    );
  }

  let history: React.ReactNode;
  if (runs.data && runs.data.length > 0) {
    history = <CiRunsTable runs={runs.data} hideAgent />;
  } else if (runs.data) {
    history = <p style={s.hint}>{tr("emptyTitle")}</p>;
  } else if (runs.isError) {
    history = <p style={s.hint}>{tr("loadError")}</p>;
  } else {
    history = <Skeleton height={56} />;
  }

  return (
    <div>
      <div style={s.header}>
        <h2 style={s.h2}>{t("heading")}</h2>
        <Badge
          dot
          color={activeCount > 0 ? "var(--ok)" : "var(--text-muted)"}
          bg={activeCount > 0 ? "var(--ok-bg)" : undefined}
        >
          {t("activeIn", { count: activeCount })}
        </Badge>
        <div style={s.actions}>
          <Button icon="RefreshCw" disabled={!installations?.length} onClick={() => setWizard("update")}>
            {t("update")}
          </Button>
          <Button kind="primary" icon="Plus" onClick={openAdd}>
            {t("add")}
          </Button>
        </div>
      </div>
      <CiImportErrors error={ciImport.error} failures={ciImport.data?.failures} />
      {list}

      <section style={s.section}>
        <label style={s.select}>
          <span style={s.label}>{t("failOn")}</span>
          <SelectInput
            value={agent.ci_fail_on}
            onChange={saveFailOn}
            options={CI_FAIL_ON_VALUES.map((v) => ({ value: v, label: t(`failOnOptions.${v}`) }))}
          />
        </label>
        <p style={s.hint}>{t("failOnHint")}</p>
      </section>

      <section style={s.section}>
        <h3 style={s.label}>{t("history")}</h3>
        {history}
      </section>

      {wizard && (
        <ExportWizard
          agent={agent}
          onlyRepos={wizard === "update" ? installations?.map((i) => i.repo) : undefined}
          onClose={() => setWizard(null)}
        />
      )}
    </div>
  );
}
