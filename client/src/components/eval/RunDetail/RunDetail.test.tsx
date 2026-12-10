// Covers: RunDetail errored case reason, dropped finding reason, matched/missed lists.
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { AgentEvalRunDetail } from "@devdigest/shared";
import messages from "../../../../messages/en/eval.json";
import { RunDetail } from "./RunDetail";

afterEach(cleanup);

const exp = { kind: "must_find" as const, file: "a.ts", start_line: 1, end_line: 2, title: "<b>leak</b>" };
const base = { findings: [], dropped: [], matched: [], missed: [], violated: [] };
const detail: AgentEvalRunDetail = {
  run: {
    id: "r", agent_id: "a", status: "completed_with_errors", started_at: "2026-01-01T00:00:00Z",
    dataset_version: 1, config_version: 1,
    config_snapshot: { provider: "p", model: "m", system_prompt: "", strategy: "s", skills: [] },
    progress: { done: 2, total: 2 },
  },
  results: [
    { ...base, case_id: "c1", case_name: "boom", outcome: "errored", error: "LLM timeout" },
    {
      ...base, case_id: "c2", case_name: "fine", outcome: "failed", missed: [exp],
      dropped: [{ finding: { file: "b.ts", start_line: 5, end_line: 6 }, reason: "quote not in diff" }],
      tokens_in: 10, tokens_out: 4, cost_usd: 0.002, duration_ms: 1500,
    },
  ],
};

describe("RunDetail", () => {
  it("shows error and dropped reasons and renders untrusted text literally", () => {
    render(
      <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
        <RunDetail detail={detail} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("Error: LLM timeout")).toBeTruthy();
    expect(screen.getByText(/Dropped: quote not in diff/)).toBeTruthy();
    // Markup in titles is shown as text, not parsed.
    expect(screen.getByText("a.ts:1-2 <b>leak</b>")).toBeTruthy();
    expect(screen.getByText("Missed")).toBeTruthy();
  });
});
