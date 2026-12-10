// Covers: RunHistory status text, running progress, compare enablement, row open.
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { AgentEvalRun } from "@devdigest/shared";
import messages from "../../../../messages/en/eval.json";
import { RunHistory } from "./RunHistory";

afterEach(cleanup);

const mk = (id: string, status: AgentEvalRun["status"], day: number, extra: Partial<AgentEvalRun> = {}): AgentEvalRun => ({
  id,
  agent_id: "a1",
  status,
  started_at: `2026-01-0${day}T00:00:00Z`,
  dataset_version: 1,
  config_version: 2,
  config_snapshot: { provider: "p", model: "m-" + id, system_prompt: "", strategy: "s", skills: [] },
  progress: { done: 8, total: 8 },
  metrics: { recall: 0.8, precision: 0.5, grounding_pass_rate: 1, invalid_citations: 0, unlabeled: 0, cases_passed: 1, cases_scored: 2, cases_errored: 0 },
  ...extra,
});

const runs = [
  mk("q", "queued", 1, { metrics: null }),
  mk("r", "running", 2, { metrics: null, progress: { done: 3, total: 8 } }),
  mk("f", "failed", 3, { metrics: null }),
  mk("e", "completed_with_errors", 4),
  mk("c", "completed", 5),
];

describe("RunHistory", () => {
  it("shows status text, progress, and gates Compare on two valid runs", () => {
    const onCompare = vi.fn();
    const onOpenRun = vi.fn();
    render(
      <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
        <RunHistory runs={runs} onCompare={onCompare} onOpenRun={onOpenRun} />
      </NextIntlClientProvider>,
    );
    // Each status is rendered as text, not colour alone.
    for (const label of ["Queued", "Running", "Failed", "Completed with errors", "Completed"]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    // Running row shows done/total progress.
    expect(screen.getAllByText("3/8").length).toBeGreaterThan(0);

    const compare = screen.getByRole("button", { name: "Compare" }) as HTMLButtonElement;
    expect(compare.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("Select run c for comparison"));
    expect(compare.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("Select run e for comparison"));
    expect(compare.disabled).toBe(false);
    fireEvent.click(compare);
    // Older run first.
    expect(onCompare.mock.calls[0]![0].id).toBe("e");
    expect(onCompare.mock.calls[0]![1].id).toBe("c");
    // Checkbox clicks must not open the detail.
    expect(onOpenRun).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("m-c"));
    expect(onOpenRun).toHaveBeenCalledTimes(1);
  });
});
