import { describe, it, expect } from "vitest";
import type { FindingRecord } from "@devdigest/shared";
import type { PrFile } from "@/lib/types";
import { groupSummary } from "./helpers";

const file = (path: string): PrFile => ({ path, additions: 1, deletions: 0, patch: null });

const finding = (id: string, path: string, dismissed = false): FindingRecord => ({
  id,
  severity: "WARNING",
  category: "bug",
  title: id,
  file: path,
  start_line: 1,
  end_line: 1,
  rationale: "r",
  suggestion: null,
  confidence: 0.9,
  kind: "finding",
  trifecta_components: null,
  evidence: null,
  review_id: "r1",
  accepted_at: null,
  dismissed_at: dismissed ? "2026-11-28T00:00:00Z" : null,
});

const byPath = (findings: FindingRecord[]) => {
  const m = new Map<string, FindingRecord[]>();
  for (const f of findings) m.set(f.file, [...(m.get(f.file) ?? []), f]);
  return m;
};

describe("groupSummary", () => {
  const crit = { ...finding("x1", "x.ts"), severity: "CRITICAL" as const };
  const dismissedCrit = { ...finding("y1", "y.ts", true), severity: "CRITICAL" as const };

  it("counts files with open findings and takes the worst open severity", () => {
    const index = byPath([finding("a1", "a.ts"), finding("a2", "a.ts"), crit]);
    expect(groupSummary([file("a.ts"), file("x.ts"), file("z.ts")], index)).toEqual({ files: 2, severity: "CRITICAL" });
  });

  it("ignores dismissed findings for both the count and the severity", () => {
    const index = byPath([finding("a1", "a.ts"), dismissedCrit]);
    expect(groupSummary([file("a.ts"), file("y.ts")], index)).toEqual({ files: 1, severity: "WARNING" });
  });

  it("is null when the group has no open findings (empty group too)", () => {
    const index = byPath([dismissedCrit]);
    expect(groupSummary([file("y.ts")], index)).toBeNull();
    expect(groupSummary([], index)).toBeNull();
  });
});
