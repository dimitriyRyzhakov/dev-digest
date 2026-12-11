"use client";

import { useTranslations } from "next-intl";
import { Icon, type IconName } from "@devdigest/ui";

export type EvalRunStatusValue =
  | "queued"
  | "running"
  | "completed"
  | "completed_with_errors"
  | "failed"
  | "interrupted";

const VIEW: Record<EvalRunStatusValue, { icon: IconName; color: string }> = {
  queued: { icon: "Clock", color: "var(--text-muted)" },
  running: { icon: "RefreshCw", color: "var(--accent)" },
  completed: { icon: "CheckCircle", color: "var(--ok)" },
  completed_with_errors: { icon: "AlertTriangle", color: "var(--warn)" },
  failed: { icon: "XCircle", color: "var(--crit)" },
  interrupted: { icon: "AlertOctagon", color: "var(--warn)" },
};

/** Run status as icon + text (never colour alone). */
export function RunStatusBadge({ status }: { status: EvalRunStatusValue }) {
  const t = useTranslations("eval.status");
  const view = VIEW[status];
  const IconCmp = Icon[view.icon];
  return (
    <span
      style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12.5, fontWeight: 600, color: view.color }}
    >
      <IconCmp size={13} aria-hidden="true" />
      {t(status)}
    </span>
  );
}
