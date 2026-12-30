/**
 * PrDetailView wiring for the PR Brief deep link (AC-13, AC-39): a file click on
 * Overview rewrites the URL to ?tab=diff&file=…&line=…, the diff tab receives
 * that focus, and switching tabs drops it. Children and data hooks are stubbed;
 * only the view's own URL logic is under test.
 */
import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import prReview from "@messages/en/prReview.json";

const replace = vi.fn();
let query = "";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => new URLSearchParams(query),
}));
vi.mock("@/components/app-shell", () => ({ AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/repo-not-found", () => ({ RepoNotFound: () => null }));
vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({ activeRepo: { full_name: "acme/api" } }),
  useRepoNotFound: () => false,
}));
vi.mock("@/lib/hooks", () => ({
  usePrIdByNumber: () => ({ prId: "pr1", isLoading: false }),
  usePullDetail: () => ({
    data: { number: 7, body: "", head_sha: "abc1234", status: "open", commits: [], files: [{ path: "src/a b.ts" }] },
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
}));
vi.mock("@/lib/hooks/reviews", () => ({
  usePrReviews: () => ({ data: [] }),
}));
vi.mock("../PrDetailHeader", () => ({
  PrDetailHeader: ({ onSetTab }: { onSetTab: (t: string) => void }) => (
    <button onClick={() => onSetTab("overview")}>to-overview</button>
  ),
}));
vi.mock("../OverviewTab", () => ({
  OverviewTab: ({ briefNav }: { briefNav: { onOpenFile: (f: string, l: number | null) => void } }) => (
    <button onClick={() => briefNav.onOpenFile("src/a b.ts", 12)}>focus-click</button>
  ),
}));
vi.mock("../FindingsTab", () => ({ FindingsTab: () => null }));
vi.mock("@/components/run-trace-drawer", () => ({
  RunTraceDrawer: ({ runId, onClose }: { runId: string; onClose: () => void }) => (
    <button onClick={onClose}>drawer-{runId}</button>
  ),
}));
vi.mock("../DiffTab", () => ({
  DiffTab: ({ focus }: { focus: { file: string; line: number | null } | null }) => (
    <div data-testid="diff-focus">{JSON.stringify(focus)}</div>
  ),
}));

import { PrDetailView } from "./PrDetailView";

function renderView() {
  render(
    <NextIntlClientProvider locale="en" messages={{ prReview }}>
      <PrDetailView repoId="r1" number={7} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  replace.mockClear();
  query = "";
});
afterEach(cleanup);

describe("PrDetailView — run trace drawer", () => {
  it("?trace=<run id> opens the shared drawer for that run; closing removes the param", () => {
    query = "tab=findings&trace=run-9";
    renderView();
    fireEvent.click(screen.getByRole("button", { name: "drawer-run-9" }));
    expect(replace).toHaveBeenCalledWith("/repos/r1/pulls/7?tab=findings");
  });

  it("is not mounted without ?trace", () => {
    query = "tab=findings";
    renderView();
    expect(screen.queryByRole("button", { name: /^drawer-/ })).toBeNull();
  });
});

describe("PrDetailView — brief deep link", () => {
  it("a file click on Overview opens ?tab=diff with the URL-encoded file and line", () => {
    query = "tab=overview";
    renderView();
    fireEvent.click(screen.getByRole("button", { name: "focus-click" }));
    expect(replace).toHaveBeenCalledWith("/repos/r1/pulls/7?tab=diff&file=src%2Fa+b.ts&line=12");
  });

  it("the diff tab gets the focus from the URL; a bad line is dropped; leaving the tab clears it", () => {
    query = "tab=diff&file=src%2Fa+b.ts&line=12";
    renderView();
    expect(JSON.parse(screen.getByTestId("diff-focus").textContent!)).toEqual({ file: "src/a b.ts", line: 12 });

    cleanup();
    query = "tab=diff&file=src%2Fa+b.ts&line=-5";
    renderView();
    expect(JSON.parse(screen.getByTestId("diff-focus").textContent!)).toEqual({ file: "src/a b.ts", line: null });

    fireEvent.click(screen.getByRole("button", { name: "to-overview" }));
    expect(replace).toHaveBeenLastCalledWith("/repos/r1/pulls/7?tab=overview");
  });

  it("file / line in the URL are ignored on other tabs", () => {
    query = "tab=overview&file=src%2Fa.ts&line=3";
    renderView();
    expect(screen.queryByTestId("diff-focus")).toBeNull();
  });
});
