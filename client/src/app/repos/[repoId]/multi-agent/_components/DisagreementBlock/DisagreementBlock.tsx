/* DisagreementBlock — "Where agents disagree": one card per place in the code
   with every agent's verdict, optionally only the places without agreement. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, SectionLabel, Toggle } from "@devdigest/ui";
import type { AgentColumn, Conflict, ConflictTake } from "@devdigest/shared";
import { SEV_COLOR, SEV_COLOR_FALLBACK } from "@/components/finding-card";
import { groupKey, isConflict } from "./helpers";
import { s } from "./styles";

export function DisagreementBlock({ groups, columns }: { groups: Conflict[]; columns: AgentColumn[] }) {
  const t = useTranslations("runs");
  const [onlyConflicts, setOnlyConflicts] = React.useState(false);
  const shown = onlyConflicts ? groups.filter((g) => isConflict(g, columns)) : groups;

  const verdictLabel = (verdict: ConflictTake["verdict"]) => {
    switch (verdict) {
      case "ignored":
        return t("conflicts.didNotFlag");
      case "running":
      case "failed":
      case "cancelled":
        return t(`status.${verdict}`);
      default:
        return verdict;
    }
  };

  return (
    <section>
      <SectionLabel
        icon="Activity"
        right={
          <label style={s.toggle}>
            {t("conflicts.onlyConflicts")}
            <Toggle on={onlyConflicts} onChange={setOnlyConflicts} size={16} />
          </label>
        }
      >
        {t("conflicts.title")}
      </SectionLabel>

      {shown.length === 0 && (
        <p style={s.empty}>{t(groups.length === 0 ? "conflicts.noGroups" : "conflicts.empty")}</p>
      )}
      <div style={s.list}>
        {shown.map((group) => (
          <article key={groupKey(group)} style={s.card}>
            <div style={s.head}>
              <Icon.Code size={13} style={s.headIcon} />
              <span className="mono" style={s.location}>
                {group.file}:{group.line}
              </span>
              <span style={s.title}>{group.title}</span>
            </div>
            <div style={s.takes(group.takes.length)}>
              {group.takes.map((take) => (
                <div key={take.run_id} style={s.take}>
                  <div style={s.agent}>{take.persona ?? t("deletedAgent")}</div>
                  <div style={s.verdict}>
                    <span style={s.dot(SEV_COLOR[take.verdict] ?? SEV_COLOR_FALLBACK)} />
                    {verdictLabel(take.verdict)}
                  </div>
                  {take.note && <div style={s.note}>{take.note}</div>}
                </div>
              ))}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
