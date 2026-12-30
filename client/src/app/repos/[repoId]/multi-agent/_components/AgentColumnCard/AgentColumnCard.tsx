/* AgentColumnCard — one agent's result in Columns mode: status, metrics and a
   compact finding list (or the error text). */
"use client";

import { useTranslations } from "next-intl";
import { Badge, Button, CircularScore, Icon, SeverityBadge } from "@devdigest/ui";
import type { AgentColumn } from "@devdigest/shared";
import { SEV_COLOR } from "@/components/finding-card";
import { STATUS_COLOR, columnMeta } from "../../helpers";
import { s } from "./styles";

export function AgentColumnCard({
  column,
  color,
  onOpenTrace,
}: {
  column: AgentColumn;
  color: string;
  onOpenTrace: () => void;
}) {
  const t = useTranslations("runs");
  const name = column.agent_name ?? t("deletedAgent");
  const done = column.status === "done";
  return (
    <article aria-label={name} style={s.card(color)}>
      <div style={s.head}>
        <span style={s.icon(color)}>
          <Icon.Users size={15} />
        </span>
        <div style={s.headMain}>
          <div style={s.name}>{name}</div>
          <Badge dot bg="transparent" color={STATUS_COLOR[column.status]} style={s.status}>
            {t(`status.${column.status}`)}
          </Badge>
          <div className="mono" style={s.meta}>
            {columnMeta(column)}
          </div>
        </div>
        {column.score != null && (
          <div role="img" aria-label={t("column.score", { score: column.score })}>
            <CircularScore score={column.score} size={32} stroke={3} />
          </div>
        )}
      </div>

      <div style={s.body}>
        {column.error && <p style={s.error}>{column.error}</p>}
        {done && column.findings.length === 0 && <p style={s.muted}>{t("column.noFindings")}</p>}
        {column.findings.map((f) => (
          <div key={f.id} style={s.finding(SEV_COLOR[f.severity]!)}>
            <SeverityBadge severity={f.severity} />
            <div style={s.findingTitle}>{f.title}</div>
            <div className="mono" style={s.location}>
              {f.file}:{f.start_line}
            </div>
          </div>
        ))}
      </div>

      <div style={s.footer}>
        <Button kind="tertiary" size="sm" aria-label={t("viewTraceOf", { agent: name })} onClick={onOpenTrace}>
          {t("viewTrace")}
        </Button>
        {done && <span style={s.muted}>{t("column.findingsCount", { count: column.findings.length })}</span>}
      </div>
    </article>
  );
}
