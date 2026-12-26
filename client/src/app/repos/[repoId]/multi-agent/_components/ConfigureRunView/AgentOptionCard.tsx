/* AgentOptionCard — one selectable agent on Configure run: name, description,
   estimated time and cost. The whole card is the checkbox's label. */
"use client";

import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { Agent, AgentEstimate } from "@devdigest/shared";
import { formatUsd } from "@/lib/format-cost";
import { formatSeconds } from "@/lib/format-duration";
import { s } from "./styles";

export function AgentOptionCard({
  agent,
  color,
  estimate,
  checked,
  limitReached,
  onToggle,
}: {
  agent: Agent;
  color: string;
  estimate: AgentEstimate | undefined;
  checked: boolean;
  /** 5 agents are selected: an unselected card cannot be checked. */
  limitReached: boolean;
  onToggle: () => void;
}) {
  const t = useTranslations("prReview.runReview");
  const disabled = !checked && limitReached;
  const time = estimate?.avg_duration_ms == null ? t("noData") : formatSeconds(estimate.avg_duration_ms);
  const cost = estimate?.avg_cost_usd == null ? t("noData") : formatUsd(estimate.avg_cost_usd);
  return (
    <label style={s.card(color, checked, disabled)}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={onToggle}
        style={{ ...s.checkbox, accentColor: color }}
      />
      <span style={s.cardIcon(color)}>
        <Icon.Users size={16} />
      </span>
      <span style={s.cardMain}>
        <span style={s.cardName}>
          {agent.name}
          {!agent.enabled && <span style={s.cardMuted}> {t("disabledTag")}</span>}
        </span>
        {agent.description && <span style={s.cardDescription}>{agent.description}</span>}
      </span>
      <span className="mono" style={s.cardMeta}>
        {time} · {cost}
      </span>
    </label>
  );
}
