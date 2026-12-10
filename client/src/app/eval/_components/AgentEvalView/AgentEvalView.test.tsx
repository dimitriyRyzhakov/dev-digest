// Covers: per-agent metric cards with deltas, run history, Compare opens the comparison modal.
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../messages/en/eval.json";

const mk = (id: string, day: number, recall: number) => ({
  id, agent_id: "a1", status: "completed" as const, started_at: `2026-01-0${day}T00:00:00Z`,
  dataset_version: 1, config_version: 1,
  config_snapshot: { provider: "p", model: "m", system_prompt: "x", strategy: "s", skills: [] },
  progress: { done: 2, total: 2 },
  metrics: { recall, precision: 0.5, grounding_pass_rate: 1, invalid_citations: 0, unlabeled: 0, cases_passed: 1, cases_scored: 2, cases_errored: 0 },
});
const runs = [mk("old", 1, 0.5), mk("new", 2, 0.75)];

vi.mock("../../../../lib/hooks/evals", () => ({
  useEvalRuns: () => ({ data: runs, isLoading: false, isError: false }),
  useEvalDashboard: () => ({ data: { agents: [{ agent_id: "a1", name: "Security Reviewer", model: "gpt-x", trend: [] }], recent_runs: [] } }),
  useEvalRun: () => ({ data: undefined }),
  useEvalComparison: (a?: string, b?: string) => ({ data: a && b ? { a: runs[0], b: runs[1] } : undefined }),
}));
vi.mock("../../../../components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import { AgentEvalView } from "./AgentEvalView";

afterEach(cleanup);

describe("AgentEvalView", () => {
  it("shows metric cards with deltas and opens Compare for two selected runs", () => {
    render(
      <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
        <AgentEvalView agentId="a1" />
      </NextIntlClientProvider>,
    );
    // Latest recall 75% vs previous 50% => +25 pt delta.
    expect(screen.getByText("Security Reviewer")).toBeTruthy();
    expect(screen.getByText("+25 pt ↑")).toBeTruthy();
    // Selecting both runs enables Compare; clicking opens the dialog.
    fireEvent.click(screen.getByLabelText("Select run old for comparison"));
    fireEvent.click(screen.getByLabelText("Select run new for comparison"));
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});
