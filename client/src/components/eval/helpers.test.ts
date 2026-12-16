import { describe, it, expect } from "vitest";
import type { AgentEvalRun } from "@devdigest/shared";
import {
  formatPct,
  formatDelta,
  latestTwoCompleted,
  canCompare,
  datasetMismatch,
  lineDiff,
  skillListDiff,
} from "./helpers";

const metrics = {
  invalid_citations: 0,
  unlabeled: 0,
  cases_passed: 1,
  cases_scored: 1,
  cases_errored: 0,
};

function run(over: Partial<AgentEvalRun> & { id: string }): AgentEvalRun {
  return {
    agent_id: "a1",
    status: "completed",
    started_at: "2026-01-01T00:00:00Z",
    dataset_version: 1,
    config_version: 1,
    config_snapshot: { provider: "p", model: "m", system_prompt: "", strategy: "s", skills: [] },
    progress: { done: 1, total: 1 },
    metrics,
    ...over,
  };
}

describe("eval helpers", () => {
  it("formats percentages and deltas", () => {
    // Expect: missing values render as an em dash, present ones as rounded percent.
    expect(formatPct(undefined)).toBe("—");
    expect(formatPct(null)).toBe("—");
    expect(formatPct(0.876)).toBe("88%");
    // Expect: signed point deltas with direction arrows and a true minus sign.
    expect(formatDelta(0.04)).toBe("+4 pt ↑");
    expect(formatDelta(-0.03)).toBe("−3 pt ↓");
    expect(formatDelta(0)).toBe("0 pt →");
  });

  it("selects and validates runs for comparison", () => {
    const r1 = run({ id: "1", started_at: "2026-01-01T00:00:00Z" });
    const r2 = run({ id: "2", started_at: "2026-01-02T00:00:00Z" });
    const r3 = run({ id: "3", started_at: "2026-01-03T00:00:00Z", status: "failed" });
    // Expect: newest two completed runs, failed one skipped.
    expect(latestTwoCompleted([r1, r2, r3]).map((r) => r.id)).toEqual(["2", "1"]);
    expect(latestTwoCompleted([r1])).toEqual([]);
    // Expect: only exactly two same-agent runs with metrics can be compared.
    expect(canCompare([r1, r2])).toBe(true);
    expect(canCompare([r1])).toBe(false);
    expect(canCompare([r1, r2, r3])).toBe(false);
    expect(canCompare([r1, run({ id: "4", agent_id: "other" })])).toBe(false);
    expect(canCompare([r1, r3])).toBe(false);
    expect(canCompare([r1, run({ id: "5", metrics: null })])).toBe(false);
    // Expect: differing dataset versions are flagged as a mismatch.
    expect(datasetMismatch(r1, run({ id: "6", dataset_version: 2 }))).toBe(true);
    expect(datasetMismatch(r1, r2)).toBe(false);
  });

  it("diffs lines and skill lists", () => {
    // Expect: unchanged line kept, removed marked del, new marked add.
    expect(lineDiff("a\nb\nc", "a\nc\nd")).toEqual([
      { type: "same", text: "a" },
      { type: "del", text: "b" },
      { type: "same", text: "c" },
      { type: "add", text: "d" },
    ]);
    // Expect: added, removed and version-bumped skills are all reported.
    const out = skillListDiff(
      [
        { id: "1", name: "x", version: 1 },
        { id: "2", name: "y", version: 1 },
      ],
      [
        { id: "1", name: "x", version: 2 },
        { id: "3", name: "z", version: 1 },
      ],
    );
    expect(out.map((e) => e.type)).toEqual(["changed", "del", "add"]);
  });
});
