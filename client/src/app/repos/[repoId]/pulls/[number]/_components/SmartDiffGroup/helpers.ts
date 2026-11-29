/* SmartDiffGroup helpers (L1, pure) — the open-findings counter on a group header. */
import { Severity as SeverityEnum } from "@devdigest/shared/contracts/findings";
import type { FindingRecord, Severity } from "@devdigest/shared";
import type { PrFile } from "@/lib/types";

/** Files of the group that have open findings, and the worst open severity. */
export interface GroupFindingSummary {
  files: number;
  severity: Severity;
}

/** A finding counts for markers and counters until it is dismissed. */
const isOpen = (f: FindingRecord): boolean => !f.dismissed_at;

/** Group header counter; `null` when no file in the group has an open finding. */
export function groupSummary(
  files: readonly PrFile[],
  byPath: ReadonlyMap<string, readonly FindingRecord[]>,
): GroupFindingSummary | null {
  const openByFile = files.map((f) => (byPath.get(f.path) ?? []).filter(isOpen));
  const open = new Set(openByFile.flat().map((f) => f.severity));
  // The contract enum is declared worst-first (CRITICAL → SUGGESTION).
  const severity = SeverityEnum.options.find((sev) => open.has(sev));
  return severity ? { files: openByFile.filter((list) => list.length > 0).length, severity } : null;
}
