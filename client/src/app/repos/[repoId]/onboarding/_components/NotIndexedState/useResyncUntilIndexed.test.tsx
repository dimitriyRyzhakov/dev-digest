import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";

const h = vi.hoisted(() => ({
  status: { data: { updatedAt: "1970-01-01T00:00:00.000Z" } as { updatedAt: string } | undefined },
  resync: { mutate: vi.fn(), isPending: false, error: null as Error | null },
}));

vi.mock("@/lib/hooks/repo-intel", () => ({
  useRepoIntelStatus: () => h.status,
  useResyncRepoIntel: () => h.resync,
}));

import { useResyncUntilIndexed } from "./useResyncUntilIndexed";

beforeEach(() => {
  h.status = { data: { updatedAt: "1970-01-01T00:00:00.000Z" } };
  h.resync = { mutate: vi.fn(), isPending: false, error: null };
});
afterEach(cleanup);

describe("useResyncUntilIndexed (AC-45)", () => {
  it("waits while updatedAt is unchanged, then calls onIndexed once it moves", () => {
    const onIndexed = vi.fn();
    const { result, rerender } = renderHook(() => useResyncUntilIndexed("r1", onIndexed));

    expect(result.current.running).toBe(false);
    act(() => result.current.start());
    expect(h.resync.mutate).toHaveBeenCalledTimes(1);
    expect(result.current.running).toBe(true);

    rerender();
    expect(onIndexed).not.toHaveBeenCalled();

    h.status = { data: { updatedAt: "2026-12-06T10:00:00.000Z" } };
    rerender();
    expect(onIndexed).toHaveBeenCalledTimes(1);
    expect(result.current.running).toBe(false);
  });

  it("stops waiting when starting the resync fails", () => {
    h.resync.mutate = vi.fn((_v: unknown, opts: { onError: () => void }) => opts.onError());
    const { result } = renderHook(() => useResyncUntilIndexed("r1", vi.fn()));
    act(() => result.current.start());
    expect(result.current.running).toBe(false);
  });
});
