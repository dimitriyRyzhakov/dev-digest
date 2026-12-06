import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ProjectDoc } from "@devdigest/shared";
import contextMessages from "@messages/en/context.json";

vi.mock("@/lib/hooks/project-context", () => ({
  useProjectDocPreview: (_repoId: string, path: string) => ({
    data: { path, commit_sha: "abc", text: `# Preview of ${path}` },
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
}));

import { ProjectDocsPicker, type PickerContext } from "./ProjectDocsPicker";

const doc = (path: string, category: ProjectDoc["category"] = "specs", tokens = 100): ProjectDoc => ({
  path,
  category,
  size_bytes: 1000,
  tokens,
  truncated: false,
  unreadable: null,
});

const DOCS = [doc("docs/architecture.md", "docs"), doc("specs/public-api.md"), doc("specs/security.md")];

function renderPicker(context: Partial<PickerContext>, onChange = vi.fn()) {
  const full: PickerContext = { attached: [], plan: [], total_tokens: 0, missing: [], ...context };
  render(
    <NextIntlClientProvider locale="en" messages={{ context: contextMessages }}>
      <ProjectDocsPicker repoId="r1" docs={DOCS} context={full} saving={false} onChange={onChange} />
    </NextIntlClientProvider>,
  );
  return onChange;
}

const rowNames = () => screen.getAllByTestId("doc-row").map((r) => within(r).getAllByText(/\.md$/)[0]?.textContent);

afterEach(cleanup);

describe("ProjectDocsPicker", () => {
  it("attaches by ticking, reorders by keyboard buttons and previews a doc", () => {
    const onChange = renderPicker({ attached: ["specs/security.md", "specs/public-api.md"], total_tokens: 317 });

    expect(screen.getByText("2 of 3 attached")).toBeInTheDocument();
    expect(screen.getByText("≈ 317 tokens")).toBeInTheDocument();
    // Attached first in send order, then the rest of the scan.
    expect(rowNames()).toEqual(["security.md", "public-api.md", "architecture.md"]);
    // Category shown as text.
    expect(within(screen.getAllByTestId("doc-row")[2]!).getByText("docs")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("checkbox", { name: /architecture\.md/ }));
    expect(onChange).toHaveBeenLastCalledWith(["specs/security.md", "specs/public-api.md", "docs/architecture.md"]);

    fireEvent.click(screen.getByRole("button", { name: "Move specs/public-api.md up" }));
    expect(onChange).toHaveBeenLastCalledWith(["specs/public-api.md", "specs/security.md"]);
    expect(screen.getByRole("button", { name: "Move specs/security.md up" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Preview specs/public-api.md" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Preview of specs/public-api.md" })).toBeInTheDocument();
  });

  it("shows a missing attached path and lets the user detach it", () => {
    const onChange = renderPicker({ attached: ["specs/gone.md", "specs/security.md"], missing: ["specs/gone.md"] });
    const gone = screen.getAllByTestId("doc-row")[0]!;
    expect(within(gone).getByText("missing")).toBeInTheDocument();
    expect(within(gone).queryByRole("button", { name: /Preview/ })).not.toBeInTheDocument();
    fireEvent.click(within(gone).getByRole("checkbox"));
    expect(onChange).toHaveBeenLastCalledWith(["specs/security.md"]);
  });

  it("shows inherited rows, 'sent once', and truncate / budget warnings from the plan", () => {
    renderPicker({
      attached: ["specs/public-api.md"],
      inherited: [
        { path: "specs/public-api.md", skill_id: "s1", skill_name: "pr-quality-rubric" },
        { path: "docs/architecture.md", skill_id: "s1", skill_name: "pr-quality-rubric" },
      ],
      plan: [
        {
          path: "specs/public-api.md",
          source_kind: "agent",
          source_name: "Security",
          commit_sha: "abc",
          tokens: 8000,
          truncated: true,
          status: "sent",
        },
        {
          path: "docs/architecture.md",
          source_kind: "skill",
          source_name: "pr-quality-rubric",
          commit_sha: "abc",
          tokens: 9000,
          truncated: false,
          status: "skipped",
          skip_reason: "budget",
        },
      ],
    });
    const inherited = screen.getAllByTestId("inherited-row");
    expect(inherited).toHaveLength(2);
    expect(within(inherited[0]!).getByText("via pr-quality-rubric")).toBeInTheDocument();
    expect(within(inherited[0]!).getByText("sent once")).toBeInTheDocument();
    expect(within(screen.getAllByTestId("doc-row")[0]!).getByText("sent once")).toBeInTheDocument();
    expect(within(screen.getAllByTestId("doc-row")[0]!).getByText("8,000 tokens")).toBeInTheDocument();
    expect(screen.getByText("specs/public-api.md is over 8 000 tokens and will be truncated.")).toBeInTheDocument();
    expect(
      screen.getByText("docs/architecture.md will be skipped: the block would go over 16 000 tokens."),
    ).toBeInTheDocument();
  });

  it("filters rows and disables reordering while filtering", () => {
    renderPicker({ attached: ["specs/security.md", "specs/public-api.md"] });
    fireEvent.change(screen.getByLabelText("Filter documents…"), { target: { value: "public" } });
    expect(rowNames()).toEqual(["public-api.md"]);
    expect(screen.getByRole("button", { name: "Move specs/public-api.md up" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Filter documents…"), { target: { value: "zzz" } });
    expect(screen.getByText("No documents match the filter.")).toBeInTheDocument();
  });
});
