// Covers: dashboard agent rows (latest metrics), recent runs with status text, empty state.
import { describe, it, expect, afterEach, vi, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../messages/en/eval.json";

const hook = vi.fn();
vi.mock("../../../../lib/hooks/evals", () => ({ useEvalDashboard: () => hook() }));
vi.mock("../../../../components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import { EvalDashboardView } from "./EvalDashboardView";

afterEach(cleanup);
beforeEach(() => hook.mockReset());

const metrics = { recall: 0.8, precision: 0.5, grounding_pass_rate: 1, invalid_citations: 0, unlabeled: 0, cases_passed: 3, cases_scored: 4, cases_errored: 0 };
const run = (id: string, status: "completed" | "failed") => ({
  id, agent_id: "a1", status, started_at: "2026-01-02T00:00:00Z", dataset_version: 1, config_version: 1,
  config_snapshot: { provider: "p", model: "m", system_prompt: "", strategy: "s", skills: [] },
  progress: { done: 4, total: 4 }, metrics, agent_name: "Security Reviewer",
});

const renderView = () =>
  render(
    <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
      <EvalDashboardView />
    </NextIntlClientProvider>,
  );

describe("EvalDashboardView", () => {
  it("lists agents with latest metrics and recent runs with status text", () => {
    hook.mockReturnValue({
      isLoading: false,
      isError: false,
      data: {
        agents: [{ agent_id: "a1", name: "Security Reviewer", model: "gpt-x", latest_run: run("r1", "completed"), trend: [] }],
        recent_runs: [run("r1", "completed"), run("r2", "failed")],
      },
    });
    renderView();
    // Agent row links to its per-agent page and shows latest recall.
    expect(screen.getByTestId("eval-dashboard")).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Security Reviewer" })[0]!.getAttribute("href")).toBe("/eval/a1");
    expect(screen.getAllByText("80%").length).toBeGreaterThan(0);
    expect(screen.getByText("Completed")).toBeTruthy();
    expect(screen.getByText("Failed")).toBeTruthy();
  });

  it("shows the empty state when no agent has cases", () => {
    hook.mockReturnValue({ isLoading: false, isError: false, data: { agents: [], recent_runs: [] } });
    renderView();
    // Empty copy is shown instead of the tables.
    expect(screen.getByText(/No eval cases yet/)).toBeTruthy();
  });
});
