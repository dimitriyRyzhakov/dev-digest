import { describe, it, expect } from "vitest";
import type { AgentEstimate } from "@devdigest/shared";
import { MAX_AGENTS, defaultAgentIds, estimateTotals, toggleAgentId } from "./agent-selection";

const agent = (id: string, enabled = true) => ({ id, enabled });
const est = (agent_id: string, avg_duration_ms: number | null, avg_cost_usd: number | null): AgentEstimate => ({
  agent_id,
  runs: 1,
  avg_duration_ms,
  avg_cost_usd,
});

describe("defaultAgentIds", () => {
  it("takes the first 5 enabled agents in list order and skips disabled ones", () => {
    const agents = [agent("a"), agent("off", false), agent("b"), agent("c"), agent("d"), agent("e"), agent("f")];
    expect(defaultAgentIds(agents)).toEqual(["a", "b", "c", "d", "e"]);
    expect(defaultAgentIds([agent("off", false)])).toEqual([]);
  });
});

describe("toggleAgentId", () => {
  it("adds and removes an agent, and ignores a sixth one", () => {
    expect(toggleAgentId(["a"], "b")).toEqual(["a", "b"]);
    expect(toggleAgentId(["a", "b"], "a")).toEqual(["b"]);
    const full = ["a", "b", "c", "d", "e"];
    expect(full).toHaveLength(MAX_AGENTS);
    expect(toggleAgentId(full, "f")).toEqual(full);
    expect(toggleAgentId(full, "c")).toEqual(["a", "b", "d", "e"]);
  });
});

describe("estimateTotals", () => {
  it("uses the slowest time and the summed cost of the selected agents only", () => {
    const totals = estimateTotals(["a", "b"], [est("a", 8000, 0.06), est("b", 5000, 0.04), est("c", 99000, 9)]);
    expect(totals.durationMs).toBe(8000);
    expect(totals.costUsd).toBeCloseTo(0.1);
    expect(totals).toMatchObject({ durationPartial: false, costPartial: false });
  });

  it("marks a total as partial when a selected agent has no value for it", () => {
    expect(estimateTotals(["a", "b"], [est("a", 8000, 0.06), est("b", 9000, null)])).toEqual({
      durationMs: 9000,
      costUsd: 0.06,
      durationPartial: false,
      costPartial: true,
    });
  });

  it("returns null, never 0, when nothing is known", () => {
    expect(estimateTotals(["a"], [est("a", null, null)])).toMatchObject({ durationMs: null, costUsd: null });
    expect(estimateTotals(["missing"], [])).toMatchObject({ durationMs: null, durationPartial: true });
  });
});
