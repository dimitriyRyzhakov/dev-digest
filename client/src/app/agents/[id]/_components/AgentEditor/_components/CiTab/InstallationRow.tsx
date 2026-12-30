"use client";

import { useFormatter, useTranslations } from "next-intl";
import { Badge, Icon } from "@devdigest/ui";
import type { CiInstallation } from "@devdigest/shared";
import { CiStatusBadge } from "@/components/ci-runs-table";
import { NO_DATA } from "@/lib/format-cost";
import { s } from "./styles";

/** Where the installation stands: open export PR, latest run, or no run yet. */
function InstallationStatus({ installation }: { installation: CiInstallation }) {
  const t = useTranslations("ci.ciTab");
  const format = useFormatter();
  const { state, pr_url, last_run } = installation;
  if (state === "pr_open") {
    const badge = (
      <Badge icon="GitPullRequest" color="var(--accent-text)" bg="var(--accent-bg)">
        {t("prOpen")}
      </Badge>
    );
    return pr_url ? (
      <a href={pr_url} target="_blank" rel="noopener noreferrer">
        {badge}
      </a>
    ) : (
      badge
    );
  }
  if (!last_run) return <Badge>{t("awaiting")}</Badge>;
  return (
    <>
      <CiStatusBadge status={last_run.status} />
      <span>{format.relativeTime(new Date(last_run.ran_at))}</span>
    </>
  );
}

/** One repository the agent is installed in. */
export function InstallationRow({
  installation,
  agentVersion,
}: {
  installation: CiInstallation;
  agentVersion: number;
}) {
  const t = useTranslations("ci");
  const { repo, agent_version, target_type } = installation;
  return (
    <div style={s.row}>
      <Icon.GitBranch size={16} style={s.rowIcon} aria-hidden="true" />
      <span className="mono" style={s.repo}>
        {repo}
      </span>
      <div style={s.meta}>
        <span className="tnum">{agent_version === null ? NO_DATA : `v${agent_version}`}</span>
        {agent_version !== null && agent_version < agentVersion && (
          <Badge color="var(--warn)" bg="var(--warn-bg)">
            {t("ciTab.outdated")}
          </Badge>
        )}
        <Badge icon="Workflow">{t(`exportWizard.targets.${target_type}`)}</Badge>
        <InstallationStatus installation={installation} />
      </div>
    </div>
  );
}
