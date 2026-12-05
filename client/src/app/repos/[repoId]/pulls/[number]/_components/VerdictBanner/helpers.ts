import type { FindingRecord } from "@devdigest/shared";

/** Blockers = CRITICAL findings that have not been dismissed. */
export function countBlockers(findings: readonly Pick<FindingRecord, "severity" | "dismissed_at">[]): number {
  return findings.filter((f) => f.severity === "CRITICAL" && !f.dismissed_at).length;
}
