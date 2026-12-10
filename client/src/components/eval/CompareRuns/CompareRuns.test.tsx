// Covers: CompareRuns values, signed deltas, versions, prompt/skill diff, dataset mismatch warning.
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { AgentEvalRun } from "@devdigest/shared";
import messages from "../../../../messages/en/eval.json";
import { CompareRuns } from "./CompareRuns";

afterEach(cleanup);

const mk = (id: string, over: Partial<AgentEvalRun>, prompt: string): AgentEvalRun => ({
  id,
  agent_id: "a1",
  status: "completed",
  started_at: "2026-01-01T00:00:00Z",
  dataset_version: 1,
  config_version: 1,
  config_snapshot: { provider: "p", model: "gpt-a", system_prompt: prompt, strategy: "s", skills: [{ id: "s1", name: "sec", version: 1 }] },
  progress: { done: 1, total: 1 },
  metrics: { recall: 0.5, precision: 0.5, grounding_pass_rate: 1, invalid_citations: 0, unlabeled: 0, cases_passed: 1, cases_scored: 1, cases_errored: 0 },
  cost_usd: 0.01,
  ...over,
});

const wrap = (a: AgentEvalRun, b: AgentEvalRun) =>
  render(
    <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
      <CompareRuns comparison={{ a, b }} />
    </NextIntlClientProvider>,
  );

describe("CompareRuns", () => {
  it("shows deltas, versions, diffs and the dataset mismatch warning", () => {
    const a = mk("a", {}, "keep\nold line");
    const b = mk("b", {
      dataset_version: 2,
      config_version: 3,
      config_snapshot: { provider: "p", model: "gpt-b", system_prompt: "keep\nnew line", strategy: "s", skills: [{ id: "s1", name: "sec", version: 2 }, { id: "s2", name: "perf", version: 1 }] },
      metrics: { recall: 0.9, precision: 0.4, grounding_pass_rate: 1, invalid_citations: 0, unlabeled: 0, cases_passed: 1, cases_scored: 1, cases_errored: 0 },
      cost_usd: 0.02,
    }, "keep\nnew line");
    wrap(a, b);
    expect(screen.getByText("+40 pt ↑")).toBeTruthy();
    expect(screen.getByText("−10 pt ↓")).toBeTruthy();
    expect(screen.getByText("+$0.010")).toBeTruthy();
    expect(screen.getByText("gpt-a")).toBeTruthy();
    expect(screen.getByText("gpt-b")).toBeTruthy();
    expect(screen.getByText("+ new line")).toBeTruthy();
    expect(screen.getByText("- old line")).toBeTruthy();
    expect(screen.getByText("~ sec v1 → v2")).toBeTruthy();
    expect(screen.getByText("+ perf v1")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("different dataset versions");
  });

  it("omits the warning when dataset versions match", () => {
    wrap(mk("a", {}, "x"), mk("b", {}, "x"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("No prompt changes")).toBeTruthy();
  });
});
