"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, Icon, SelectInput } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { TARGETS } from "./constants";
import { s } from "./styles";

/** Step 1 — repository and CI system, with the reason when it cannot continue. */
export function TargetStep({
  agent,
  repos,
  repo,
  onRepo,
  checking,
  blockedBy,
  checkError,
}: {
  agent: Agent;
  repos: string[];
  repo: string | null;
  onRepo: (repo: string) => void;
  checking: boolean;
  blockedBy: string | null;
  checkError: string | null;
}) {
  const t = useTranslations("ci.exportWizard");
  return (
    <>
      {repo === null ? (
        <p style={s.note}>{t("noRepos")}</p>
      ) : (
        <label>
          <span style={s.label}>{t("repoLabel")}</span>
          <SelectInput value={repo} onChange={onRepo} options={repos} />
        </label>
      )}
      <div style={s.grid}>
        {TARGETS.map(({ key, icon, available }) => {
          const TargetIcon = Icon[icon];
          return (
            <div key={key} style={s.target(available)} aria-disabled={!available}>
              <div style={s.targetHead}>
                <span style={s.targetIcon}>
                  <TargetIcon size={18} aria-hidden="true" />
                </span>
                <span style={s.cardTitle}>{t(`targets.${key}`)}</span>
                <span style={s.right}>
                  {available ? (
                    <Badge color="var(--accent-text)" bg="var(--accent-bg)">
                      {t("recommended")}
                    </Badge>
                  ) : (
                    <Badge>{t("comingSoon")}</Badge>
                  )}
                </span>
              </div>
              <div style={s.targetDesc}>{t(`targets.${key}Desc`)}</div>
            </div>
          );
        })}
      </div>
      <div aria-live="polite">
        {agent.provider !== "openrouter" && (
          <p style={s.error}>
            {t.rich("providerBlocked", {
              provider: agent.provider,
              link: (text) => (
                <Link href={`/agents/${agent.id}?tab=config`} style={s.link}>
                  {text}
                </Link>
              ),
            })}
          </p>
        )}
        {checking && <p style={s.note}>{t("checking")}</p>}
        {!checking && blockedBy && <p style={s.error}>{t("otherAgent", { file: blockedBy })}</p>}
        {!checking && checkError && <p style={s.note}>{t("checkFailed", { message: checkError })}</p>}
      </div>
    </>
  );
}
