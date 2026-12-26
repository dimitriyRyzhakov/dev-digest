"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { CiRunStatus } from "@devdigest/shared";

/** CI run status as text plus colour. */
export function CiStatusBadge({ status }: { status: CiRunStatus }) {
  const t = useTranslations("ci.runs.status");
  const ok = status === "succeeded";
  return (
    <Badge dot color={ok ? "var(--ok)" : "var(--crit)"} bg={ok ? "var(--ok-bg)" : "var(--crit-bg)"}>
      {t(status)}
    </Badge>
  );
}
