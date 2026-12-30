/**
 * Data-layer hooks: query keys stay stable (other code and the cache depend on
 * the exact arrays), refreshers hit the right keys, and number → uuid lookup.
 * `fetch` is mocked — no API needed.
 */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { agentKeys, useUpdateAgent } from "./agents";
import { coreKeys, usePrIdByNumber } from "./core";
import {
  reviewKeys,
  useBriefGenerating,
  useFindingAction,
  useGenerateBrief,
  useMultiAgentRun,
  usePrBlast,
  usePrBrief,
  usePrHistory,
  usePrIntent,
  usePrRunsRefresh,
  usePrSmartDiff,
  useRecalculateIntent,
  useRefreshOnRunsSettled,
  useStartMultiAgentRun,
} from "./reviews";
import { repoIntelKeys } from "./repo-intel";
import { SILENT_ERROR_META } from "@/lib/query-meta";
import { traceKeys, useRunTrace } from "./trace";
import { skillKeys, useSetAgentSkills } from "./skills";
import { onboardingKeys, TOUR_POLL_MS, useGenerateTour, useOnboardingTour } from "./onboarding";

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { qc, wrapper };
}

function mockFetchJson(body: unknown) {
  return vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } }),
  );
}

afterEach(() => vi.restoreAllMocks());

describe("query keys — exact shapes are part of the cache contract", () => {
  it("keeps the arrays used before the key factories existed", () => {
    expect(agentKeys.list()).toEqual(["agents"]);
    expect(agentKeys.detail("a1")).toEqual(["agent", "a1"]);
    expect(agentKeys.providerModels("openai")).toEqual(["provider-models", "openai"]);
    expect(coreKeys.pulls("repo1")).toEqual(["pulls", "repo1"]);
    expect(coreKeys.pull("pr1")).toEqual(["pull", "pr1"]);
    expect(reviewKeys.list("pr1")).toEqual(["reviews", "pr1"]);
    expect(reviewKeys.activeRuns("pr1")).toEqual(["pr-active-runs", "pr1"]);
    expect(reviewKeys.runs("pr1")).toEqual(["pr-runs", "pr1"]);
    expect(repoIntelKeys.state("repo1")).toEqual(["repo-intel-state", "repo1"]);
    expect(traceKeys.run("r1")).toEqual(["run-trace", "r1"]);
    expect(skillKeys.list()).toEqual(["skills"]);
    expect(skillKeys.detail("s1")).toEqual(["skill", "s1"]);
    expect(skillKeys.agentLinks("a1")).toEqual(["agent-skills", "a1"]);
  });

  it("agentLinksAll is a prefix of every per-agent links key", () => {
    const all = skillKeys.agentLinksAll();
    expect(skillKeys.agentLinks("a1").slice(0, all.length)).toEqual([...all]);
  });

  it("providerModelsAll is a prefix of every per-provider key (prefix invalidation)", () => {
    const all = agentKeys.providerModelsAll();
    expect(agentKeys.providerModels("anthropic").slice(0, all.length)).toEqual([...all]);
  });
});

describe("usePrRunsRefresh", () => {
  it("invalidates only the PR's active runs / history / reviews", () => {
    const { qc, wrapper } = setup();
    const spy = vi.spyOn(qc, "invalidateQueries");
    const { result } = renderHook(() => usePrRunsRefresh("pr1"), { wrapper });
    result.current.activeRuns();
    result.current.history();
    result.current.reviews();
    expect(spy.mock.calls.map((c) => c[0]?.queryKey)).toEqual([
      ["pr-active-runs", "pr1"],
      ["pr-runs", "pr1"],
      ["reviews", "pr1"],
    ]);
  });

  it("is a no-op without a prId (PR not resolved yet)", () => {
    const { qc, wrapper } = setup();
    const spy = vi.spyOn(qc, "invalidateQueries");
    const { result } = renderHook(() => usePrRunsRefresh(null), { wrapper });
    result.current.activeRuns();
    result.current.history();
    result.current.intent();
    expect(spy).not.toHaveBeenCalled();
  });

  it("M3: intent() invalidates only the PR's intent key", () => {
    const { qc, wrapper } = setup();
    const spy = vi.spyOn(qc, "invalidateQueries");
    const { result } = renderHook(() => usePrRunsRefresh("pr1"), { wrapper });
    result.current.intent();
    expect(reviewKeys.intent("pr1")).toEqual(["pr-intent", "pr1"]);
    expect(spy.mock.calls.map((c) => c[0]?.queryKey)).toEqual([["pr-intent", "pr1"]]);
  });

  it("M4: blast() invalidates only the PR's blast key", () => {
    const { qc, wrapper } = setup();
    const spy = vi.spyOn(qc, "invalidateQueries");
    const { result } = renderHook(() => usePrRunsRefresh("pr1"), { wrapper });
    result.current.blast();
    expect(spy.mock.calls.map((c) => c[0]?.queryKey)).toEqual([["pr-blast", "pr1"]]);
  });
});

describe("usePrBlast / usePrHistory (M4)", () => {
  it("keys on the PR and GETs /pulls/:id/blast", async () => {
    expect(reviewKeys.blast("pr1")).toEqual(["pr-blast", "pr1"]);
    const body = { changed_symbols: [], downstream: [], summary: "0 changed symbols, no downstream callers found." };
    const fetchSpy = mockFetchJson(body);
    const { qc, wrapper } = setup();
    const { result } = renderHook(() => usePrBlast("pr1"), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(body);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toMatch(/\/pulls\/pr1\/blast$/);
    expect(qc.getQueryData(["pr-blast", "pr1"])).toEqual(body);
  });

  it("keys on the PR and GETs /pulls/:id/history", async () => {
    expect(reviewKeys.history("pr1")).toEqual(["pr-history", "pr1"]);
    const body = {
      history: [
        { pr_number: 3, title: "Fix", merged_at: "2026-11-01T00:00:00Z", author: "a", files_overlap: ["x.ts"], notes: "" },
      ],
    };
    const fetchSpy = mockFetchJson(body);
    const { wrapper } = setup();
    const { result } = renderHook(() => usePrHistory("pr1"), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(body);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toMatch(/\/pulls\/pr1\/history$/);
  });

  it("does not fetch without a prId", () => {
    const fetchSpy = mockFetchJson({});
    const { wrapper } = setup();
    renderHook(() => usePrBlast(null), { wrapper });
    renderHook(() => usePrHistory(undefined), { wrapper });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("useRefreshOnRunsSettled", () => {
  const settledKeys = [
    ["reviews", "pr1"],
    ["pr-runs", "pr1"],
    ["pr-intent", "pr1"],
    ["pr-smart-diff", "pr1"],
    ["pr-blast", "pr1"],
    ["pr-history", "pr1"],
  ];

  it("invalidates reviews, runs, intent, smart diff, blast and history when active runs go 1 → 0", async () => {
    const { qc, wrapper } = setup();
    qc.setQueryData(reviewKeys.activeRuns("pr1"), [{ run_id: "r1", agent_id: null, agent_name: null, ran_at: null }]);
    mockFetchJson([{ run_id: "r1", agent_id: null, agent_name: null, ran_at: null }]);
    const spy = vi.spyOn(qc, "invalidateQueries");
    const { rerender } = renderHook(() => useRefreshOnRunsSettled("pr1"), { wrapper });
    expect(spy).not.toHaveBeenCalled();
    act(() => qc.setQueryData(reviewKeys.activeRuns("pr1"), []));
    rerender();
    await waitFor(() => expect(spy.mock.calls.map((c) => c[0]?.queryKey)).toEqual(settledKeys));
  });

  it("does nothing when no run was active (0 → 0) or runs start (0 → 1)", () => {
    const { qc, wrapper } = setup();
    qc.setQueryData(reviewKeys.activeRuns("pr1"), []);
    mockFetchJson([]);
    const spy = vi.spyOn(qc, "invalidateQueries");
    const { rerender } = renderHook(() => useRefreshOnRunsSettled("pr1"), { wrapper });
    act(() => qc.setQueryData(reviewKeys.activeRuns("pr1"), [{ run_id: "r1", agent_id: null, agent_name: null, ran_at: null }]));
    rerender();
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("usePrIntent", () => {
  it("GETs /pulls/:id/intent and returns the response", async () => {
    const fetchSpy = mockFetchJson({ intent: null });
    const { wrapper } = setup();
    const { result } = renderHook(() => usePrIntent("pr1"), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual({ intent: null });
    expect(String(fetchSpy.mock.calls[0]?.[0])).toMatch(/\/pulls\/pr1\/intent$/);
  });
});

describe("useRecalculateIntent", () => {
  it("POSTs /pulls/:id/intent/recalculate, writes the intent cache and invalidates intent + PR detail", async () => {
    const intent = { pr_id: "pr1", intent: "New intent" };
    const fetchSpy = mockFetchJson({ intent, cached: false, pr_refreshed: true });
    const { qc, wrapper } = setup();
    const spy = vi.spyOn(qc, "invalidateQueries");
    const { result } = renderHook(() => useRecalculateIntent("pr1"), { wrapper });
    await act(async () => {
      await result.current.mutateAsync();
    });
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(String(url)).toMatch(/\/pulls\/pr1\/intent\/recalculate$/);
    expect((init as RequestInit).method).toBe("POST");
    expect(qc.getQueryData(reviewKeys.intent("pr1"))).toEqual({ intent });
    expect(spy).toHaveBeenCalledWith({ queryKey: reviewKeys.intent("pr1") });
    expect(spy).toHaveBeenCalledWith({ queryKey: coreKeys.pull("pr1") });
  });
});

describe("usePrSmartDiff", () => {
  it("keys on the PR and GETs /pulls/:id/smart-diff", async () => {
    expect(reviewKeys.smartDiff("pr1")).toEqual(["pr-smart-diff", "pr1"]);
    const body = { groups: [], split_suggestion: { too_big: false, total_lines: 0, proposed_splits: [] } };
    const fetchSpy = mockFetchJson(body);
    const { qc, wrapper } = setup();
    const { result } = renderHook(() => usePrSmartDiff("pr1"), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(body);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toMatch(/\/pulls\/pr1\/smart-diff$/);
    expect(qc.getQueryData(["pr-smart-diff", "pr1"])).toEqual(body);
  });

  it("does not fetch without a prId", () => {
    const fetchSpy = mockFetchJson({});
    const { wrapper } = setup();
    renderHook(() => usePrSmartDiff(null), { wrapper });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("usePrBrief / useGenerateBrief (M5)", () => {
  const brief = {
    summary: "Adds a rate limiter.",
    risks: [],
    review_focus: [{ file: "src/a.ts", line: 3, reason: "the limiter" }],
    head_sha: "abc1234",
    missing_inputs: [],
    model: "gpt-4.1",
    cost_usd: 0.001,
    tokens_in: 1200,
    tokens_out: 300,
    generated_at: "2026-12-07T10:00:00Z",
  };

  it("keys on the PR and GETs /pulls/:id/brief", async () => {
    expect(reviewKeys.brief("pr1")).toEqual(["pr-brief", "pr1"]);
    const fetchSpy = mockFetchJson({ brief: null });
    const { wrapper } = setup();
    const { result } = renderHook(() => usePrBrief("pr1"), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual({ brief: null });
    expect(String(fetchSpy.mock.calls[0]?.[0])).toMatch(/\/pulls\/pr1\/brief$/);
  });

  it("does not fetch without a prId", () => {
    const fetchSpy = mockFetchJson({});
    const { wrapper } = setup();
    renderHook(() => usePrBrief(null), { wrapper });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("POSTs /pulls/:id/brief and writes the returned brief into the cache", async () => {
    const fetchSpy = mockFetchJson({ brief });
    const { qc, wrapper } = setup();
    const { result } = renderHook(() => useGenerateBrief("pr1"), { wrapper });
    await act(async () => {
      await result.current.mutateAsync();
    });
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(String(url)).toMatch(/\/pulls\/pr1\/brief$/);
    expect((init as RequestInit).method).toBe("POST");
    expect(qc.getQueryData(reviewKeys.brief("pr1"))).toEqual({ brief });
  });

  it("opts out of the global error toast (PrBriefCard shows the failure inline)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: { code: "llm_error", message: "boom" } }), { status: 502 }),
    );
    const { qc, wrapper } = setup();
    const { result } = renderHook(() => useGenerateBrief("pr1"), { wrapper });
    await act(async () => {
      await result.current.mutateAsync().catch(() => undefined);
    });
    const [mutation] = qc.getMutationCache().getAll();
    expect(mutation?.meta?.[SILENT_ERROR_META]).toBe(true);
  });

  it("useBriefGenerating is true while a generation of that PR runs", async () => {
    let resolve: (r: Response) => void = () => {};
    vi.spyOn(globalThis, "fetch").mockReturnValue(new Promise<Response>((r) => (resolve = r)));
    const { wrapper } = setup();
    const { result } = renderHook(
      () => ({ gen: useGenerateBrief("pr1"), running: useBriefGenerating("pr1"), other: useBriefGenerating("pr2") }),
      { wrapper },
    );
    expect(result.current.running).toBe(false);
    act(() => result.current.gen.mutate());
    await waitFor(() => expect(result.current.running).toBe(true));
    expect(result.current.other).toBe(false);
    await act(async () => {
      resolve(new Response(JSON.stringify({ brief }), { status: 200 }));
    });
    await waitFor(() => expect(result.current.running).toBe(false));
  });
});

describe("multi-agent run hooks (M7)", () => {
  const multiRun = (id: string, ...statuses: string[]) => ({ id, columns: statuses.map((status) => ({ status })) });
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

  afterEach(() => vi.useRealTimers());

  it("useMultiAgentRun refetches every 4 s while an agent runs and stops when all are finished", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(json({ run: multiRun("m1", "done", "running") }))
      .mockImplementation(async () => json({ run: multiRun("m1", "done", "failed") }));
    const { wrapper } = setup();
    const { result } = renderHook(() => useMultiAgentRun("pr1", "m1"), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(String(fetchSpy.mock.calls[0]?.[0])).toMatch(/\/pulls\/pr1\/multi-agent\?run=m1$/);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(4100);
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(12_000);
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("useMultiAgentRun without a run id asks for the latest one", async () => {
    const fetchSpy = mockFetchJson({ run: null });
    const { wrapper } = setup();
    const { result } = renderHook(() => useMultiAgentRun("pr1"), { wrapper });
    await waitFor(() => expect(result.current.data).toEqual({ run: null }));
    expect(String(fetchSpy.mock.calls[0]?.[0])).toMatch(/\/pulls\/pr1\/multi-agent$/);
  });

  it("useStartMultiAgentRun posts the agent ids, seeds the new run and refreshes the PR's runs", async () => {
    const run = multiRun("m2", "running");
    const fetchSpy = mockFetchJson(run);
    const { qc, wrapper } = setup();
    const inval = vi.spyOn(qc, "invalidateQueries");
    const { result } = renderHook(() => useStartMultiAgentRun(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ prId: "pr1", agentIds: ["a1", "a2"] });
    });
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(String(url)).toMatch(/\/pulls\/pr1\/multi-agent-run$/);
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({ agent_ids: ["a1", "a2"] });
    expect(qc.getQueryData(reviewKeys.multiAgent("pr1", "m2"))).toEqual({ run });
    expect(inval.mock.calls.map((c) => c[0]?.queryKey)).toEqual([
      ["pr-multi-agent", "pr1"],
      ["pr-runs", "pr1"],
      ["pr-active-runs", "pr1"],
      ["reviews", "pr1"],
    ]);
    expect(qc.getMutationCache().getAll()[0]?.meta?.[SILENT_ERROR_META]).toBe(true);
  });

  it("useFindingAction refreshes the PR's reviews and its multi-runs", async () => {
    mockFetchJson({ finding: {} });
    const { qc, wrapper } = setup();
    const inval = vi.spyOn(qc, "invalidateQueries");
    const { result } = renderHook(() => useFindingAction(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ findingId: "f1", action: "accept", prId: "pr1" });
    });
    expect(inval.mock.calls.map((c) => c[0]?.queryKey)).toEqual([
      ["reviews", "pr1"],
      ["pr-multi-agent", "pr1"],
    ]);
  });

  it("useRunTrace asks again when the trace is not saved yet, but not on other errors", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(json({ error: { code: "not_found", message: "no trace" } }, 404))
      .mockResolvedValueOnce(json({ raw_output: "ok" }));
    const { wrapper } = setup();
    const { result } = renderHook(() => useRunTrace("r1"), { wrapper });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });
    await waitFor(() => expect(result.current.data).toEqual({ raw_output: "ok" }));
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    fetchSpy.mockReset();
    fetchSpy.mockResolvedValue(json({}, 500));
    const failed = renderHook(() => useRunTrace("r2"), { wrapper });
    await waitFor(() => expect(failed.result.current.isError).toBe(true));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});

describe("usePrIdByNumber", () => {
  it("resolves the route's PR number to the row uuid from the pulls list", async () => {
    mockFetchJson([
      { id: "uuid-7", number: 7 },
      { id: "uuid-8", number: 8 },
    ]);
    const { wrapper } = setup();
    const { result } = renderHook(() => usePrIdByNumber("repo1", 8), { wrapper });
    await waitFor(() => expect(result.current.prId).toBe("uuid-8"));
    expect(result.current.isLoading).toBe(false);
  });

  it("returns null for a number that isn't in the list", async () => {
    mockFetchJson([{ id: "uuid-7", number: 7 }]);
    const { wrapper } = setup();
    const { result } = renderHook(() => usePrIdByNumber("repo1", 99), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.prId).toBeNull();
  });
});

describe("useUpdateAgent", () => {
  it("writes the saved agent into its detail cache and invalidates the list", async () => {
    const saved = { id: "a1", name: "Renamed", version: 2 };
    mockFetchJson(saved);
    const { qc, wrapper } = setup();
    const inval = vi.spyOn(qc, "invalidateQueries");
    const { result } = renderHook(() => useUpdateAgent(), { wrapper });
    await act(() => result.current.mutateAsync({ id: "a1", patch: { name: "Renamed" } }));
    expect(qc.getQueryData(agentKeys.detail("a1"))).toEqual(saved);
    expect(inval.mock.calls.some((c) => JSON.stringify(c[0]?.queryKey) === JSON.stringify(["agents"]))).toBe(true);
  });
});

describe("useSetAgentSkills", () => {
  it("writes the ordered links optimistically and posts them as `links`", async () => {
    const { qc, wrapper } = setup();
    const fetchSpy = mockFetchJson([
      { agent_id: "a1", skill_id: "s2", order: 0, enabled: true },
      { agent_id: "a1", skill_id: "s1", order: 1, enabled: false },
    ]);
    const { result } = renderHook(() => useSetAgentSkills(), { wrapper });
    act(() => {
      result.current.mutate({
        agentId: "a1",
        links: [
          { skill_id: "s2", enabled: true },
          { skill_id: "s1", enabled: false },
        ],
      });
    });
    await waitFor(() =>
      expect(qc.getQueryData(skillKeys.agentLinks("a1"))).toEqual([
        { agent_id: "a1", skill_id: "s2", order: 0, enabled: true },
        { agent_id: "a1", skill_id: "s1", order: 1, enabled: false },
      ]),
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(String(url)).toMatch(/\/agents\/a1\/skills$/);
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({
      links: [
        { skill_id: "s2", enabled: true },
        { skill_id: "s1", enabled: false },
      ],
    });
  });
});

describe("useOnboardingTour / useGenerateTour (M5)", () => {
  const tourState = (running: boolean) => ({
    tour: null,
    index: { indexed: true, status: "full", reason: null, commit_sha: "abc", files_indexed: 10 },
    generation: { running, job_id: running ? "j1" : null, last_error: null, last_error_at: null },
  });
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

  afterEach(() => vi.useRealTimers());

  it("keys on the repo and GETs /repos/:id/onboarding", async () => {
    expect(onboardingKeys.tour("r1")).toEqual(["onboarding-tour", "r1"]);
    const fetchSpy = mockFetchJson(tourState(false));
    const { wrapper } = setup();
    const { result } = renderHook(() => useOnboardingTour("r1"), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(String(fetchSpy.mock.calls[0]?.[0])).toMatch(/\/repos\/r1\/onboarding$/);
  });

  it("polls while a generation job runs and stops once it is idle", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(json(tourState(true)))
      .mockResolvedValue(json(tourState(false)));
    const { wrapper } = setup();
    const { result } = renderHook(() => useOnboardingTour("r1"), { wrapper });
    await waitFor(() => expect(result.current.data?.generation.running).toBe(true));
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(TOUR_POLL_MS + 100);
    });
    await waitFor(() => expect(result.current.data?.generation.running).toBe(false));
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(TOUR_POLL_MS * 3);
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("does not fetch without a repoId", () => {
    const fetchSpy = mockFetchJson({});
    const { wrapper } = setup();
    renderHook(() => useOnboardingTour(null), { wrapper });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("POSTs /repos/:id/onboarding/generate and invalidates the tour key", async () => {
    const fetchSpy = mockFetchJson({ state: "accepted", job_id: "j1" });
    const { qc, wrapper } = setup();
    const spy = vi.spyOn(qc, "invalidateQueries");
    const { result } = renderHook(() => useGenerateTour("r1"), { wrapper });
    await act(async () => {
      await result.current.mutateAsync();
    });
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(String(url)).toMatch(/\/repos\/r1\/onboarding\/generate$/);
    expect((init as RequestInit).method).toBe("POST");
    expect(spy).toHaveBeenCalledWith({ queryKey: onboardingKeys.tour("r1") });
  });
});
