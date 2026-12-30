"use client";

import { useTranslations } from "next-intl";
import { Badge, Button, Icon } from "@devdigest/ui";
import { POST_AS, TRIGGERS } from "./constants";
import type { CiConfig } from "./helpers";
import { s } from "./styles";

/** Step 3 — triggers, required secrets and where the results go. */
export function ConfigureStep({
  config,
  onChange,
  confirming,
  onConfirm,
  onCancel,
}: {
  config: CiConfig;
  onChange: (next: CiConfig) => void;
  /** A change waits for the user to accept losing the workflow edits. */
  confirming: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations("ci.exportWizard");
  return (
    <>
      <div role="group" aria-label={t("triggerLabel")}>
        <span style={s.label}>{t("triggerLabel")}</span>
        <div style={s.chips}>
          {TRIGGERS.map((trigger) => {
            const on = config.triggers.includes(trigger);
            const triggers = TRIGGERS.filter((x) => config.triggers.includes(x) !== (x === trigger));
            return (
              <button
                key={trigger}
                type="button"
                aria-pressed={on}
                style={s.chip(on)}
                onClick={() => onChange({ ...config, triggers })}
              >
                {on && <Icon.Check size={13} aria-hidden="true" />}
                {`pull_request:${trigger}`}
              </button>
            );
          })}
        </div>
        {config.triggers.length === 0 && (
          <p role="alert" style={{ ...s.error, ...s.underTable }}>
            {t("triggerRequired")}
          </p>
        )}
      </div>

      <div>
        <span style={s.label}>{t("secretsLabel")}</span>
        <table style={s.secrets} aria-label={t("secretsLabel")}>
          <tbody>
            <tr>
              <th scope="row" className="mono" style={s.secretName}>
                OPENROUTER_API_KEY
              </th>
              <td style={s.secretDesc}>{t("openrouterSecretDesc")}</td>
            </tr>
            <tr>
              <th scope="row" className="mono" style={{ ...s.secretName, ...s.secretDivider }}>
                GITHUB_TOKEN
              </th>
              <td style={{ ...s.secretDesc, ...s.secretDivider }}>{t("githubSecretDesc")}</td>
            </tr>
          </tbody>
        </table>
        <p style={{ ...s.note, ...s.underTable }}>{t("secretNote", { key: "OPENROUTER_API_KEY" })}</p>
      </div>

      <fieldset style={s.fieldset}>
        <legend style={s.label}>{t("postResultsLabel")}</legend>
        {POST_AS.map((value) => (
          <label key={value} style={s.radio}>
            <input
              type="radio"
              name="post_as"
              style={s.radioInput}
              checked={config.post_as === value}
              onChange={() => onChange({ ...config, post_as: value })}
            />
            {t(`postAs.${value}`)}
            {value === "github_review" && (
              <Badge color="var(--accent-text)" bg="var(--accent-bg)">
                {t("recommended")}
              </Badge>
            )}
          </label>
        ))}
      </fieldset>

      {confirming && (
        <div role="alert" style={s.confirm}>
          {t("regenerateQuestion")}
          <div style={s.confirmActions}>
            <Button size="sm" kind="danger" onClick={onConfirm}>
              {t("regenerate")}
            </Button>
            <Button size="sm" onClick={onCancel}>
              {t("keepEdits")}
            </Button>
          </div>
        </div>
      )}

      <div style={s.info}>
        <Icon.Info size={15} style={s.infoIcon} aria-hidden="true" />
        <span>{t.rich("blockMergeNote", { b: (text) => <strong>{text}</strong> })}</span>
      </div>
    </>
  );
}
