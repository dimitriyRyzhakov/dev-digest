// Covers: pollInterval (AC-16) and useStartEvalRun POST target.
import { createElement, type ReactNode } from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { pollInterval, isActiveRun, useStartEvalRun, useEvalCase, useUpdateEvalCase, useDeleteEvalCase } from "./evals";

afterEach(() => vi.unstubAllGlobals());

describe("pollInterval", () => {
  it("polls every 2 s while a run is queued or running, otherwise stops", () => {
    // Expected: 2000 when any run is active.
    expect(pollInterval([{ status: "completed" }, { status: "queued" }])).toBe(2000);
    expect(pollInterval([{ status: "running" }])).toBe(2000);
    // Expected: false when all terminal, empty or undefined.
    expect(pollInterval([{ status: "completed" }, { status: "failed" }])).toBe(false);
    expect(pollInterval([])).toBe(false);
    expect(pollInterval(undefined)).toBe(false);
    expect(isActiveRun({ status: "running" })).toBe(true);
  });
});

describe("useStartEvalRun", () => {
  it("POSTs to /agents/:id/eval-runs", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: "r1" }), { status: 202 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client: qc }, children);
    const { result } = renderHook(() => useStartEvalRun(), { wrapper });

    result.current.mutate({ agentId: "agent-1" });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    // Expected: one POST to the agent's eval-runs endpoint.
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toMatch(/\/agents\/agent-1\/eval-runs$/);
    expect(init.method).toBe("POST");
  });
});

describe("eval-case hooks send agent_id", () => {
  const setup = (body: unknown) => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false }, queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client: qc }, children);
    return { fetchMock, wrapper };
  };

  it("GET, PUT and DELETE /eval-cases/:id carry ?agent_id=", async () => {
    const g = setup({ id: "c1", agent_id: "agent-1" });
    const q = renderHook(() => useEvalCase("c1", "agent-1"), { wrapper: g.wrapper });
    await waitFor(() => expect(q.result.current.isSuccess).toBe(true));
    // Expected: agent_id query param on GET.
    expect(String(g.fetchMock.mock.calls[0]![0])).toMatch(/\/eval-cases\/c1\?agent_id=agent-1$/);

    const u = setup({ id: "c1", agent_id: "agent-1" });
    const upd = renderHook(() => useUpdateEvalCase(), { wrapper: u.wrapper });
    upd.result.current.mutate({ id: "c1", agentId: "agent-1", input: {} as never });
    await waitFor(() => expect(upd.result.current.isSuccess).toBe(true));
    // Expected: agent_id query param on PUT.
    expect(String(u.fetchMock.mock.calls[0]![0])).toMatch(/\/eval-cases\/c1\?agent_id=agent-1$/);
    expect(u.fetchMock.mock.calls[0]![1].method).toBe("PUT");

    const d = setup({ dataset_version: 2 });
    const del = renderHook(() => useDeleteEvalCase(), { wrapper: d.wrapper });
    del.result.current.mutate({ id: "c1", agentId: "agent-1" });
    await waitFor(() => expect(del.result.current.isSuccess).toBe(true));
    // Expected: agent_id query param on DELETE.
    expect(String(d.fetchMock.mock.calls[0]![0])).toMatch(/\/eval-cases\/c1\?agent_id=agent-1$/);
    expect(d.fetchMock.mock.calls[0]![1].method).toBe("DELETE");
  });
});
