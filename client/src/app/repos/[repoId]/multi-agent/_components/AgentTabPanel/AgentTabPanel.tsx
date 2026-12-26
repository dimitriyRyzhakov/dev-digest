/* AgentTabPanel — the selected agent in Tabs mode: summary card and its findings
   as full finding cards with their actions. */
"use client";

import { useTranslations } from "next-intl";
import { Badge, Button, CircularScore } from "@devdigest/ui";
import type { AgentColumn } from "@devdigest/shared";
import { FindingCard, type FindingSource } from "@/components/finding-card";
import { useFindingAction } from "@/lib/hooks/reviews";
import { STATUS_COLOR, columnMeta } from "../../helpers";
import { s } from "./styles";

export function AgentTabPanel({
  column,
  color,
  prId,
  source,
  onOpenTrace,
}: {
  column: AgentColumn;
  color: string;
  prId: string;
  source: FindingSource;
  onOpenTrace: () => void;
}) {
  const t = useTranslations("runs");
  const action = useFindingAction();
  const name = column.agent_name ?? t("deletedAgent");
  const done = column.status === "done";
  return (
    <div style={s.root}>
      <div style={s.summaryCard(color)}>
        {column.score != null && (
          <div role="img" aria-label={t("column.score", { score: column.score })}>
            <CircularScore score={column.score} />
          </div>
        )}
        <div style={s.main}>
          <div style={s.nameRow}>
            <span style={s.name}>{name}</span>
            <Badge dot bg="transparent" color={STATUS_COLOR[column.status]}>
              {t(`status.${column.status}`)}
            </Badge>
          </div>
          {column.error && <p style={s.error}>{column.error}</p>}
          {done && <p style={s.summary}>{column.summary || t("tabs.noSummary")}</p>}
        </div>
        <div style={s.side}>
          <Button kind="tertiary" size="sm" aria-label={t("viewTraceOf", { agent: name })} onClick={onOpenTrace}>
            {t("viewTrace")}
          </Button>
          <span className="mono" style={s.meta}>
            {columnMeta(column)}
          </span>
        </div>
      </div>

      {done && column.findings.length === 0 && <p style={s.muted}>{t("column.noFindings")}</p>}
      {column.findings.map((f, i) => (
        <FindingCard
          key={f.id}
          f={f}
          defaultExpanded={i === 0}
          pending={action.isPending}
          source={source}
          variant="multi-agent"
          onAction={(act) => action.mutate({ findingId: f.id, action: act, prId })}
        />
      ))}
    </div>
  );
}
