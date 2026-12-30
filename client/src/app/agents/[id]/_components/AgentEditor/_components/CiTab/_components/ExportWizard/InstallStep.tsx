"use client";

import { useTranslations } from "next-intl";
import { Badge, Icon } from "@devdigest/ui";
import type { InstallChoice } from "./helpers";
import { s } from "./styles";

/** Step 4 — open a PR or download a zip, then the result or the failure. */
export function InstallStep({
  repo,
  fileCount,
  choice,
  onChoice,
  prUrl,
  error,
}: {
  repo: string;
  fileCount: number;
  choice: InstallChoice;
  onChoice: (choice: InstallChoice) => void;
  prUrl: string | null;
  error: string | null;
}) {
  const t = useTranslations("ci.exportWizard");
  return (
    <>
      <div style={s.cards}>
        <button
          type="button"
          aria-pressed={choice === "open_pr"}
          style={s.card(choice === "open_pr")}
          onClick={() => onChoice("open_pr")}
        >
          <span style={s.targetHead}>
            <Icon.GitPullRequest size={17} aria-hidden="true" />
            <span style={s.cardTitle}>{t("installCardTitle")}</span>
            <span style={s.right}>
              <Badge color="var(--accent-text)" bg="var(--accent-bg)">
                {t("recommended")}
              </Badge>
            </span>
          </span>
          <span style={s.cardBody}>{t("installCardBody", { repo, count: fileCount })}</span>
        </button>
        <button
          type="button"
          aria-pressed={choice === "zip"}
          style={s.card(choice === "zip")}
          onClick={() => onChoice("zip")}
        >
          <span style={s.targetHead}>
            <Icon.Copy size={17} aria-hidden="true" />
            <span style={s.cardTitle}>{t("zipCardTitle")}</span>
            <span style={{ ...s.note, ...s.right }}>{t("zipCardNote")}</span>
          </span>
        </button>
      </div>
      <div aria-live="polite">
        {prUrl && (
          <p style={s.note}>
            {t("prReady")}{" "}
            <a href={prUrl} target="_blank" rel="noopener noreferrer" style={s.link}>
              {t("openPr")}
            </a>
          </p>
        )}
        {error !== null && <p style={s.error}>{t("exportFailed", { message: error })}</p>}
      </div>
    </>
  );
}
