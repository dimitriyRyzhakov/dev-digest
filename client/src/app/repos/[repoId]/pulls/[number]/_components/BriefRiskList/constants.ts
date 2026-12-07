import { SEV, type IconName } from "@devdigest/ui";
import type { RiskSeverity } from "@devdigest/shared";

/** Icon + colour per brief risk severity; colours only from `SEV` (client INSIGHTS 2026-11-20). */
export const RISK_TONE: Record<RiskSeverity, { color: string; icon: IconName }> = {
  high: { color: SEV.CRITICAL.c, icon: "AlertOctagon" },
  medium: { color: SEV.WARNING.c, icon: "AlertTriangle" },
  low: { color: SEV.SUGGESTION.c, icon: "Info" },
};
