import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type React from "react";
import type { ProjectDocList } from "@devdigest/shared";
import contextMessages from "@messages/en/context.json";
import commonMessages from "@messages/en/common.json";
import { ApiError } from "@/lib/api";

type Query = { data?: ProjectDocList; isLoading: boolean; isError: boolean; error: unknown; refetch: () => void };

const h = vi.hoisted(() => ({
  docs: null as unknown as Query,
  preview: { data: undefined as unknown, isLoading: false, isError: false, error: null as unknown },
  refresh: { mutate: vi.fn(), isPending: false, isError: false, error: null as Error | null },
  clone: { mutate: vi.fn(), isPending: false, isError: false, error: null as Error | null },
  refetch: vi.fn(),
}));

// Shell and data hooks mocked at the module boundary: no query client, no network.
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({ repos: [{ id: "r1", full_name: "acme/payments-api" }] }),
  useRepoNotFound: () => false,
}));
vi.mock("@/lib/hooks/project-context", () => ({
  useProjectDocs: () => h.docs,
  useRefreshProjectDocs: () => h.refresh,
  useProjectDocPreview: () => ({ ...h.preview, refetch: h.refetch }),
}));
vi.mock("@/lib/hooks/core", () => ({ useRefreshRepo: () => h.clone }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { ProjectContextView } from "./ProjectContextView";

const SCANNED_AT = new Date(Date.now() - 5 * 60_000).toISOString();

const LIST: ProjectDocList = {
  state: "ok",
  commit_sha: "abc123",
  scanned_at: SCANNED_AT,
  total_found: 612,
  docs: [
    { path: "docs/architecture.md", category: "docs", size_bytes: 900, tokens: 120, truncated: false, unreadable: null },
    { path: "specs/public-api.md", category: "specs", size_bytes: 800, tokens: 90, truncated: false, unreadable: null },
  ],
  used_by: { "specs/public-api.md": { agents: 3, skills: 1 } },
};

const ok = (data: ProjectDocList | undefined, over: Partial<Query> = {}): Query => ({
  data,
  isLoading: false,
  isError: false,
  error: null,
  refetch: h.refetch,
  ...over,
});

function renderView() {
  return render(
    <NextIntlClientProvider locale="en" now={new Date()} messages={{ context: contextMessages, common: commonMessages }}>
      <ProjectContextView repoId="r1" />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  h.docs = ok(LIST);
  h.preview = { data: { path: "specs/public-api.md", commit_sha: "abc123", text: "# Public API\n\n<b>raw</b>" }, isLoading: false, isError: false, error: null };
  h.refresh = { mutate: vi.fn(), isPending: false, isError: false, error: null };
  h.clone = { mutate: vi.fn(), isPending: false, isError: false, error: null };
  h.refetch.mockReset();
});
afterEach(cleanup);

describe("ProjectContextView", () => {
  it("lists docs with category, footer and cap, then previews the selected doc with used-by counts", () => {
    renderView();
    const row = screen.getByRole("button", { name: /public-api\.md/ });
    expect(within(row).getByText("specs/")).toBeInTheDocument();
    expect(within(row).getByText("specs")).toBeInTheDocument();
    expect(screen.getByText("612 files · last scanned 5 minutes ago")).toBeInTheDocument();
    expect(screen.getByText("Showing 2 of 612")).toBeInTheDocument();
    expect(screen.getByText("Select a doc to preview it.")).toBeInTheDocument();

    fireEvent.click(row);
    expect(row).toHaveAttribute("aria-current", "true");
    expect(screen.getByText("Used by 3 agents · 1 skill")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Public API" })).toBeInTheDocument();
    expect(screen.getByText("<b>raw</b>")).toBeInTheDocument();
  });

  it("refreshes, disables Refresh while scanning, and keeps the list on a Refresh error", () => {
    const { rerender } = renderView();
    fireEvent.click(screen.getByRole("button", { name: "Refresh the doc scan" }));
    expect(h.refresh.mutate).toHaveBeenCalledTimes(1);

    h.refresh = { ...h.refresh, isPending: true };
    rerender(
      <NextIntlClientProvider locale="en" now={new Date()} messages={{ context: contextMessages, common: commonMessages }}>
        <ProjectContextView repoId="r1" />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("button", { name: "Refresh the doc scan" })).toBeDisabled();
    expect(screen.getByText("Scanning…")).toBeInTheDocument();

    h.refresh = { ...h.refresh, isPending: false, isError: true, error: new ApiError("GitHub sync failed", 502) };
    rerender(
      <NextIntlClientProvider locale="en" now={new Date()} messages={{ context: contextMessages, common: commonMessages }}>
        <ProjectContextView repoId="r1" />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Refresh failed: GitHub sync failed");
    expect(screen.getByRole("button", { name: /architecture\.md/ })).toBeInTheDocument();
  });

  it("shows the not-cloned state and starts the clone from its Refresh", () => {
    h.docs = ok({ ...LIST, state: "not_cloned", docs: [], total_found: 0, scanned_at: null, commit_sha: null });
    h.clone.mutate.mockImplementation((_id: string, opts: { onSuccess: () => void }) => opts.onSuccess());
    renderView();
    expect(screen.getByText("Repo not cloned yet")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Refresh the doc scan" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(h.clone.mutate).toHaveBeenCalledWith("r1", expect.anything());
    expect(h.refetch).toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("Cloning started");
  });

  it("shows the empty-scan state without claiming other features read docs", () => {
    h.docs = ok({ ...LIST, docs: [], total_found: 0 });
    renderView();
    expect(screen.getByText("No Markdown docs found")).toBeInTheDocument();
    expect(screen.getByText(/injected into their agent reviews/)).toBeInTheDocument();
    expect(screen.queryByText(/PR brief/)).not.toBeInTheDocument();
  });

  it("shows a load error with retry, and a 422 preview as an error state", () => {
    h.docs = ok(undefined, { isError: true, error: new ApiError("boom", 500) });
    renderView();
    expect(screen.getByText("Couldn’t load project docs")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(h.refetch).toHaveBeenCalled();
    cleanup();

    h.docs = ok(LIST);
    h.preview = { data: undefined, isLoading: false, isError: true, error: new ApiError("too large", 422) };
    renderView();
    fireEvent.click(screen.getByRole("button", { name: /public-api\.md/ }));
    expect(screen.getByText("Couldn’t load this doc")).toBeInTheDocument();
    expect(screen.getByText(/binary or larger than 64 KB/)).toBeInTheDocument();
  });
});
