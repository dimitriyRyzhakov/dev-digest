// Covers: EvalsTab outcome text, deltas, run disabled with 0 cases, newest-first history incl. failed.
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { AgentEvalCase, AgentEvalRun } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/eval.json";

const state: { cases: AgentEvalCase[]; runs: AgentEvalRun[] } = { cases: [], runs: [] };

vi.mock("@/lib/hooks/evals", () => ({
  useEvalCases: () => ({ data: { dataset_version: 1, cases: state.cases }, isLoading: false, isError: false }),
  useEvalRuns: () => ({ data: state.runs, isLoading: false, isError: false }),
  useEvalRun: () => ({ data: undefined }),
  useEvalComparison: () => ({ data: undefined }),
  useStartEvalRun: () => ({ mutate: vi.fn(), isPending: false, error: null }),
  useDeleteEvalCase: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/components/EvalCaseEditor/EvalCaseEditor", () => ({ EvalCaseEditor: () => null }));

import { EvalsTab } from "./EvalsTab";

afterEach(cleanup);

const metrics = (recall: number) => ({
  recall,
  precision: 0.5,
  grounding_pass_rate: 1,
  invalid_citations: 0,
  unlabeled: 0,
  cases_passed: 1,
  cases_scored: 1,
  cases_errored: 0,
});
const run = (id: string, started_at: string, over: Partial<AgentEvalRun> = {}): AgentEvalRun => ({
  id,
  agent_id: "a1",
  status: "completed",
  started_at,
  dataset_version: 1,
  config_version: 1,
  config_snapshot: { provider: "openai", model: "m-" + id, system_prompt: "p", strategy: "s", skills: [] },
  progress: { done: 1, total: 1 },
  metrics: metrics(0.5),
  ...over,
});
const kase = (id: string, outcome: AgentEvalCase["last_outcome"]): AgentEvalCase => ({
  id,
  agent_id: "a1",
  name: "case-" + id,
  input_diff: "d",
  expectations: [
    { kind: "must_find", file: "a.ts", start_line: 1, end_line: 2 },
    { kind: "must_not_flag", file: "b.ts", start_line: 1, end_line: 1 },
  ],
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  last_outcome: outcome,
});

const renderTab = () =>
  render(
    <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
      <EvalsTab agentId="a1" agentName="Sec" />
    </NextIntlClientProvider>,
  );

describe("EvalsTab", () => {
  it("disables Run all with a reason when there are no cases", () => {
    state.cases = [];
    state.runs = [];
    renderTab();
    // Expect: button disabled and the reason is visible text.
    expect(screen.getByRole("button", { name: /Run all evals/ })).toBeDisabled();
    expect(screen.getByText("Add at least one eval case to run evals")).toBeInTheDocument();
  });

  it("shows outcome text, counts, signed deltas and newest-first history", () => {
    state.cases = [kase("1", "passed"), kase("2", "never_run"), kase("3", null)];
    state.runs = [
      run("old", "2026-01-01T00:00:00Z", { metrics: metrics(0.5) }),
      run("new", "2026-01-03T00:00:00Z", { metrics: metrics(0.75) }),
      run("bad", "2026-01-02T00:00:00Z", { status: "failed", metrics: null }),
    ];
    renderTab();
    // Expect: each outcome rendered as text, never-run for missing outcome.
    expect(screen.getByText("passed")).toBeInTheDocument();
    expect(screen.getAllByText("never run")).toHaveLength(2);
    expect(screen.getAllByText(/1 must find/)).toHaveLength(3);
    // Expect: recall delta vs previous completed run is +25 pt up.
    expect(screen.getByText("+25 pt ↑")).toBeInTheDocument();
    // Expect: history rows newest first, failed run included.
    const rows = within(screen.getByRole("region", { name: "Run history" })).getAllByRole("row");
    expect(rows[1]).toHaveTextContent("m-new");
    expect(rows[2]).toHaveTextContent("m-bad");
    expect(rows[2]).toHaveTextContent("Failed");
    expect(rows[3]).toHaveTextContent("m-old");
    expect(screen.getByRole("button", { name: /Run all evals/ })).toBeEnabled();
  });
});
