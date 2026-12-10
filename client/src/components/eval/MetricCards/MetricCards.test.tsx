import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { AgentEvalRun } from "@devdigest/shared";
import messages from "../../../../messages/en/eval.json";
import { MetricCards } from "./MetricCards";
import { RunStatusBadge } from "../RunStatusBadge";

afterEach(cleanup);

const run: AgentEvalRun = {
  id: "r1",
  agent_id: "a1",
  status: "completed",
  started_at: "2026-01-01T00:00:00Z",
  dataset_version: 1,
  config_version: 1,
  config_snapshot: { provider: "p", model: "m", system_prompt: "", strategy: "s", skills: [] },
  progress: { done: 3, total: 3 },
  metrics: {
    recall: 0.8,
    precision: null,
    grounding_pass_rate: 1,
    invalid_citations: 2,
    unlabeled: 1,
    cases_passed: 2,
    cases_scored: 3,
    cases_errored: 0,
  },
  cost_usd: 0.0123,
  duration_ms: 4500,
};

const wrap = (ui: React.ReactNode) =>
  render(
    <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
      {ui}
    </NextIntlClientProvider>,
  );

describe("MetricCards", () => {
  it("renders all metrics with a dash for missing precision, and status text", () => {
    wrap(
      <>
        <MetricCards run={run} deltas={{ recall: 0.04 }} />
        <RunStatusBadge status="completed_with_errors" />
      </>,
    );
    // Expect: every metric label is shown.
    for (const label of ["Recall", "Precision", "Grounding pass rate", "Invalid citations", "Unlabeled findings", "Cases passed", "Cost", "Duration"]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    // Expect: missing precision shows an em dash, others formatted.
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.getByText(/80%/)).toBeInTheDocument();
    expect(screen.getByText("2/3")).toBeInTheDocument();
    expect(screen.getByText("+4 pt ↑")).toBeInTheDocument();
    // Expect: status is conveyed by text, not colour alone.
    expect(screen.getByText("Completed with errors")).toBeInTheDocument();
  });
});
