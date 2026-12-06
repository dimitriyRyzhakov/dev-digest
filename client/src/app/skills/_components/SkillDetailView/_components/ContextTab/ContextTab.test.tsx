import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ProjectDocList, Skill, SkillProjectContext } from "@devdigest/shared";
import contextMessages from "@messages/en/context.json";

const h = vi.hoisted(() => ({
  repoId: "r1" as string | null,
  docs: null as unknown as ProjectDocList,
  ctx: null as unknown as SkillProjectContext,
  save: { mutate: vi.fn(), isPending: false, isError: false, error: null, variables: undefined as string[] | undefined },
}));

// Data hooks mocked at the module boundary: no query client, no network.
vi.mock("@/lib/repo-context", () => ({ useActiveRepo: () => ({ repoId: h.repoId }) }));
vi.mock("@/lib/hooks/core", () => ({ useRefreshRepo: () => ({ mutate: vi.fn(), isPending: false }) }));
vi.mock("@/lib/hooks/project-context", () => ({
  useProjectDocs: () => ({ data: h.docs, isLoading: false, isError: false, error: null, refetch: vi.fn() }),
  useSkillContext: () => ({ data: h.ctx, isLoading: false, refetch: vi.fn() }),
  useSaveSkillContext: () => h.save,
  useProjectDocPreview: () => ({ data: undefined, isLoading: true }),
}));

import { ContextTab } from "./ContextTab";

const SKILL: Skill = {
  id: "s1",
  name: "pr-quality-rubric",
  description: "Rubric",
  type: "rubric",
  source: "manual",
  body: "# body",
  enabled: true,
  version: 5,
};

const doc = (path: string) => ({ path, category: "specs" as const, size_bytes: 100, tokens: 50, truncated: false, unreadable: null });

function renderTab() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ context: contextMessages }}>
      <ContextTab skill={SKILL} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  h.repoId = "r1";
  h.docs = {
    state: "ok",
    commit_sha: "abc",
    scanned_at: null,
    total_found: 2,
    docs: [doc("specs/public-api.md"), doc("specs/security.md")],
    used_by: {},
  };
  h.ctx = { attached: ["specs/security.md", "specs/public-api.md"], plan: [], total_tokens: 100, missing: [] };
  h.save = { mutate: vi.fn(), isPending: false, isError: false, error: null, variables: undefined };
});
afterEach(cleanup);

describe("Skill ContextTab", () => {
  it("shows the inherit note and 'Serializes as' in send order, and saves a reorder", () => {
    renderTab();
    expect(screen.getByText("Any agent using this skill inherits these documents.")).toBeInTheDocument();
    expect(screen.getByText("Serializes as")).toBeInTheDocument();
    expect(screen.getByTestId("serializes-as").textContent).toBe(
      "## Project context\n- specs/security.md\n- specs/public-api.md",
    );
    fireEvent.click(screen.getByRole("button", { name: "Move specs/public-api.md up" }));
    expect(h.save.mutate).toHaveBeenCalledWith(["specs/public-api.md", "specs/security.md"]);
  });

  it("shows the pending order while a save runs", () => {
    h.save = { ...h.save, isPending: true, variables: ["specs/public-api.md"] };
    renderTab();
    expect(screen.getByText("1 of 2 attached")).toBeInTheDocument();
    expect(screen.getByTestId("serializes-as").textContent).toBe("## Project context\n- specs/public-api.md");
  });

  it("asks for a repo when none is active", () => {
    h.repoId = null;
    renderTab();
    expect(screen.getByText("Select a repo")).toBeInTheDocument();
    expect(screen.queryByTestId("serializes-as")).not.toBeInTheDocument();
  });
});
