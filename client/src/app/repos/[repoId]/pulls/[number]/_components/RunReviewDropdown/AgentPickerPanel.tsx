/* AgentPickerPanel — dropdown body: agents with checkboxes and estimated time,
   and the run button. Mounted on open, so each open starts from the default
   selection. */
"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, Icon } from "@devdigest/ui";
import { MAX_AGENTS, defaultAgentIds, toggleAgentId } from "@/lib/agent-selection";
import { formatSeconds } from "@/lib/format-duration";
import { useAgents } from "@/lib/hooks/agents";
import { useAgentEstimates } from "@/lib/hooks/reviews";
import { s } from "./styles";

export function AgentPickerPanel({
  warnMerged,
  pending,
  error,
  onRun,
}: {
  warnMerged: boolean;
  pending: boolean;
  error: string | null;
  onRun: (agentIds: string[]) => void;
}) {
  const t = useTranslations("prReview.runReview");
  const router = useRouter();
  const { data: agents, isError, refetch } = useAgents();
  const { data: estimates } = useAgentEstimates();
  // null = untouched, so the default selection applies as soon as agents load.
  const [picked, setPicked] = React.useState<string[] | null>(null);
  const ids = picked ?? defaultAgentIds(agents ?? []);
  const full = ids.length >= MAX_AGENTS;

  const timeLabel = (agentId: string) => {
    const ms = estimates?.find((e) => e.agent_id === agentId)?.avg_duration_ms;
    return ms == null ? t("noData") : `~${formatSeconds(ms)}`;
  };

  return (
    <div style={s.panel}>
      {warnMerged && (
        <>
          <div style={s.warning}>
            <Icon.AlertTriangle size={14} style={s.warningIcon} />
            {t("mergedWarning")}
          </div>
          <div style={s.divider} />
        </>
      )}

      <div style={s.head}>
        <span style={s.headLabel}>{t("pickAgents")}</span>
        <button type="button" style={s.clear} onClick={() => setPicked([])}>
          {t("clear")}
        </button>
      </div>

      {!agents && !isError && (
        <div role="status" style={s.loading}>
          {t("loadingAgents")}
        </div>
      )}
      {!agents && isError && (
        <button type="button" style={s.linkRow} onClick={() => refetch()}>
          <Icon.RefreshCw size={14} />
          {t("agentsError")}
        </button>
      )}
      {agents?.length === 0 && (
        <button type="button" style={s.linkRow} onClick={() => router.push("/agents")}>
          <Icon.Plus size={14} />
          {t("noAgents")}
        </button>
      )}
      {agents?.map((a) => {
        const checked = ids.includes(a.id);
        return (
          <label key={a.id} style={s.agentRow(!checked && full)}>
            <input
              type="checkbox"
              checked={checked}
              disabled={!checked && full}
              onChange={() => setPicked(toggleAgentId(ids, a.id))}
              style={s.checkbox}
            />
            <Icon.Cpu size={14} style={s.agentIcon} />
            <span style={s.agentName}>
              {a.name}
              {!a.enabled && <span style={s.muted}> {t("disabledTag")}</span>}
            </span>
            <span className="mono" style={s.time}>
              {timeLabel(a.id)}
            </span>
          </label>
        );
      })}

      <div style={s.divider} />
      <div style={s.runArea}>
        <Button
          kind="primary"
          size="sm"
          icon="Users"
          full
          disabled={ids.length === 0 || pending}
          onClick={() => onRun(ids)}
        >
          {t("runMulti", { count: ids.length })}
        </Button>
        {full && <div style={s.hint}>{t("maxHint", { max: MAX_AGENTS })}</div>}
        {error && (
          <div role="alert" style={s.error}>
            {error}
          </div>
        )}
      </div>
      <div style={s.divider} />
      <button type="button" style={s.linkRow} onClick={() => router.push("/agents")}>
        <Icon.Settings size={14} />
        {t("configureAgents")}
      </button>
    </div>
  );
}
