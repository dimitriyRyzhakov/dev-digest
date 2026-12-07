/* BriefRiskList — the PR Brief's Risk areas: severity icon (colour + accessible
   name), title, `file[:line]` reference and an expandable explanation. All text
   is model output, rendered as plain text. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { BriefRisk } from "@devdigest/shared";
import { BriefFileRef, type BriefNav } from "../BriefFileRef";
import { RISK_TONE } from "./constants";
import { s } from "./styles";

export function BriefRiskList({ risks, nav }: { risks: BriefRisk[]; nav: BriefNav }) {
  const t = useTranslations("brief");
  return (
    <section style={s.root} aria-label={t("riskAreas")}>
      <div style={s.label}>
        <Icon.AlertTriangle size={13} />
        {t("riskAreas")}
      </div>
      {risks.length === 0 ? (
        <span style={s.empty}>{t("noRisks")}</span>
      ) : (
        <ul style={s.list}>
          {risks.map((r, i) => (
            <RiskItem key={`${i}:${r.file}:${r.title}`} risk={r} nav={nav} />
          ))}
        </ul>
      )}
    </section>
  );
}

function RiskItem({ risk, nav }: { risk: BriefRisk; nav: BriefNav }) {
  const t = useTranslations("brief");
  const [open, setOpen] = React.useState(false);
  const explanationId = React.useId();
  const tone = RISK_TONE[risk.severity];
  const SevIcon = Icon[tone.icon];
  const severity = t(`severity.${risk.severity}`);
  return (
    <li style={s.item} data-severity={risk.severity}>
      <div style={s.head}>
        <div style={s.body}>
          <span role="img" aria-label={severity} title={severity} style={s.icon(tone.color)}>
            <SevIcon size={14} />
          </span>
          <div style={s.main}>
            <span style={s.title}>{risk.title}</span>
            <BriefFileRef file={risk.file} line={risk.line} nav={nav} />
          </div>
        </div>
        {/* Chevron in its own segment after a vertical divider (design 1/3). */}
        <button
          type="button"
          style={s.toggle}
          aria-expanded={open}
          aria-controls={explanationId}
          aria-label={open ? t("hideExplanation") : t("showExplanation")}
          title={open ? t("hideExplanation") : t("showExplanation")}
          onClick={() => setOpen((o) => !o)}
        >
          <Icon.ChevronDown size={14} style={s.chevron(open)} />
        </button>
      </div>
      {open && (
        <p id={explanationId} style={s.explanation}>
          {risk.explanation}
        </p>
      )}
    </li>
  );
}
