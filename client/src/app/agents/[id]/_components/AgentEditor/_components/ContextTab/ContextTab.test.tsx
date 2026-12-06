import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Agent, AgentProjectContext, ProjectDocList } from "@devdigest/shared";
import contextMessages from "@messages/en/context.json";

const h = vi.hoisted(() => ({
  repoId: "r1" as string | null,
  docs: null as unknown as ProjectDocList,
  ctx: null as unknown as AgentProjectContext,
  save: { mutate: vi.fn(), isPending: false, isError: false, error: null, variables: undefined as string[] | undefined },
}));

// Data hooks mocked at the module boundary: no query client, no network.
vi.mock("@/lib/repo-context", () => ({ useActiveRepo: () => ({ repoId: h.repoId }) }));
vi.mock("@/lib/hooks/core", () => ({ useRefreshRepo: () => ({ mutate: vi.fn(), isPending: false }) }));
vi.mock("@/lib/hooks/project-context", () => ({
  useProjectDocs: () => ({ data: h.docs, isLoading: false, isError: false, error: null, refetch: vi.fn() }),
  useAgentContext: () => ({ data: h.ctx, isLoading: false, refetch: vi.fn() }),
  useSaveAgentContext: () => h.save,
  useProjectDocPreview: () => ({ data: undefined, isLoading: true }),
}));

import { ContextTab } from "./ContextTab";

const AGENT: Agent = {
  id: "ag1",
  name: "Security Reviewer",
  description: "Flags secrets",
  provider: "openai",
  model: "gpt-4.1",
  system_prompt: "You are a security reviewer.",
  output_schema: null,
  strategy: "single-pass",
  ci_fail_on: "critical",
  repo_intel: true,
  enabled: true,
  version: 1,
};

const doc = (path: string, tokens: number) => ({
  path,
  category: "specs" as const,
  size_bytes: 100,
  tokens,
  truncated: false,
  unreadable: null,
});

function renderTab(agent: Agent = AGENT) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ context: contextMessages }}>
      <ContextTab agent={agent} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  h.repoId = "r1";
  h.docs = {
    state: "ok",
    commit_sha: "abc",
    scanned_at: null,
    total_found: 3,
    docs: [doc("specs/public-api.md", 9000), doc("specs/rate-limiting.md", 9000), doc("specs/security.md", 200)],
    used_by: {},
  };
  h.ctx = {
    attached: ["specs/public-api.md", "specs/rate-limiting.md"],
    inherited: [{ path: "specs/public-api.md", skill_id: "s1", skill_name: "pr-quality-rubric" }],
    plan: [
      { path: "specs/public-api.md", source_kind: "agent", source_name: "Security Reviewer", commit_sha: "abc", tokens: 9000, truncated: false, status: "sent" },
      { path: "specs/rate-limiting.md", source_kind: "agent", source_name: "Security Reviewer", commit_sha: "abc", tokens: 9000, truncated: false, status: "skipped", skip_reason: "budget" },
    ],
    total_tokens: 9000,
    missing: [],
  };
  h.save = { mutate: vi.fn(), isPending: false, isError: false, error: null, variables: undefined };
});
afterEach(cleanup);

describe("Agent ContextTab", () => {
  it("shows the via-skill row, 'sent once', the budget warning and the total, and saves a tick", () => {
    renderTab();
    expect(screen.getByText("2 of 3 attached")).toBeInTheDocument();
    const inherited = screen.getByTestId("inherited-row");
    expect(within(inherited).getByText("via pr-quality-rubric")).toBeInTheDocument();
    expect(within(inherited).getByText("sent once")).toBeInTheDocument();
    expect(
      screen.getByText("specs/rate-limiting.md will be skipped: the block would go over 16 000 tokens."),
    ).toBeInTheDocument();
    expect(screen.getByText("≈ 9000 tokens")).toBeInTheDocument();
    // Single-pass: no map-reduce note.
    expect(screen.queryByText(/×N in map-reduce/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("checkbox", { name: /security\.md/ }));
    expect(h.save.mutate).toHaveBeenCalledWith(["specs/public-api.md", "specs/rate-limiting.md", "specs/security.md"]);
  });

  it("states the ×N cost for map-reduce and auto agents", () => {
    renderTab({ ...AGENT, strategy: "map-reduce" });
    expect(screen.getByText(/once per changed file \(×N in map-reduce\)/)).toBeInTheDocument();
    cleanup();
    renderTab({ ...AGENT, strategy: "auto" });
    expect(screen.getByText(/With the auto strategy/)).toBeInTheDocument();
  });

  it("asks for a repo when none is active, and shows the not-cloned state", () => {
    h.repoId = null;
    renderTab();
    expect(screen.getByText("Select a repo")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    cleanup();

    h.repoId = "r1";
    h.docs = { ...h.docs, state: "not_cloned", docs: [] };
    renderTab();
    expect(screen.getByText("Repo not cloned yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeInTheDocument();
  });
});
