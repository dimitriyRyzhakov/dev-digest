import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type React from "react";
import type { OnboardingTour, OnboardingTourState } from "@devdigest/shared";
import onboardingMessages from "@messages/en/onboarding.json";
import contextMessages from "@messages/en/context.json";
import commonMessages from "@messages/en/common.json";

type Query = { data?: OnboardingTourState; isLoading: boolean; error: Error | null; refetch: () => void };

const h = vi.hoisted(() => ({
  query: null as unknown as Query,
  generate: { mutate: vi.fn(), isPending: false, isError: false, error: null as Error | null },
  resync: { mutate: vi.fn(), isPending: false, error: null as Error | null },
  refetch: vi.fn(),
}));

// Shell, data hooks and the Mermaid renderer (needs a real browser) mocked at the module boundary.
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({ repos: [{ id: "r1", full_name: "acme/payments-api" }] }),
  useRepoNotFound: () => false,
}));
vi.mock("@/lib/hooks/onboarding", () => ({
  useOnboardingTour: () => h.query,
  useGenerateTour: () => h.generate,
}));
vi.mock("@/lib/hooks/repo-intel", () => ({
  useRepoIntelStatus: () => ({ data: { updatedAt: "1970-01-01T00:00:00.000Z" } }),
  useResyncRepoIntel: () => h.resync,
}));
vi.mock("@/components/mermaid-diagram", async () => {
  const React = await import("react");
  return {
    MermaidDiagram: ({ chart, onInvalid }: { chart: string; onInvalid?: () => void }) => {
      React.useEffect(() => {
        if (chart.includes("BROKEN")) onInvalid?.();
      }, [chart, onInvalid]);
      return <div data-testid="mermaid">{chart}</div>;
    },
  };
});

import { OnboardingTourView } from "./OnboardingTourView";

const notes = { incomplete_reason: null, empty_reason: null };

const TOUR: OnboardingTour = {
  status: "complete",
  reason: null,
  commit_sha: "sha1",
  generated_at: new Date(Date.now() - 2 * 3600_000).toISOString(),
  model: "deepseek/deepseek-v4-flash",
  cost_usd: 0.014,
  files_indexed: 12450,
  dropped_count: 2,
  sections: {
    architecture: {
      ...notes,
      prose: "Requests enter through `src/server.ts`. <script>alert(1)</script>",
      diagram: { mermaid: "flowchart LR\n  a[client]:::external --> b[server.ts]:::entry", text_alternative: "client calls server.ts" },
      stack: ["Node"],
      top_level: ["src/"],
    },
    critical_paths: { ...notes, items: [{ path: "src/server.ts", reason: "App bootstrap" }] },
    run_locally: {
      ...notes,
      items: [
        { command: "pnpm install", comment: null },
        { command: "pnpm dev", comment: "http://localhost:3000" },
      ],
    },
    reading_path: { ...notes, items: [{ path: "src/api/public/index.ts", why: "Public contract" }] },
    first_tasks: { ...notes, items: [{ title: "Add a /health probe", path: "src/api/public/health.ts", complexity: "low" }] },
  },
};

function stateOf(over: Partial<OnboardingTourState> = {}): OnboardingTourState {
  return {
    tour: TOUR,
    index: { indexed: true, status: "full", reason: null, commit_sha: "sha1", files_indexed: 12450 },
    generation: { running: false, job_id: null, last_error: null, last_error_at: null },
    ...over,
  };
}

const query = (data: OnboardingTourState | undefined, over: Partial<Query> = {}): Query => ({
  data,
  isLoading: false,
  error: null,
  refetch: h.refetch,
  ...over,
});

function renderView() {
  return render(
    <NextIntlClientProvider
      locale="en"
      now={new Date()}
      messages={{ onboarding: onboardingMessages, context: contextMessages, common: commonMessages }}
    >
      <OnboardingTourView repoId="r1" />
    </NextIntlClientProvider>,
  );
}

const writeText = vi.fn();

beforeEach(() => {
  h.query = query(stateOf());
  h.generate = { mutate: vi.fn(), isPending: false, isError: false, error: null };
  h.resync = { mutate: vi.fn(), isPending: false, error: null };
  h.refetch.mockReset();
  writeText.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  window.location.hash = "";
});
afterEach(cleanup);

describe("OnboardingTourView — stored tour", () => {
  it("shows the header, five sections and the grounded items", async () => {
    const { container } = renderView();

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Onboarding for payments-api");
    expect(
      screen.getByText(
        "Generated from index of 12,450 files · last refreshed 2 hours ago · $0.014 · deepseek/deepseek-v4-flash",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("2 items dropped as unverified")).toBeInTheDocument();

    const toc = screen.getByRole("navigation", { name: "On this page" });
    expect(within(toc).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual([
      "#architecture",
      "#critical-paths",
      "#run-locally",
      "#reading-path",
      "#first-tasks",
    ]);

    // Markdown prose: raw HTML escaped, path as inline code.
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).toContain("<script>alert(1)</script>");
    const proseCode = screen.getByText("src/server.ts", { selector: "code" });
    // Tour prose uses the accent inline-code chip (U6.7).
    expect(proseCode.style.background).toBe("var(--accent-bg)");
    // A model tour shows no Stack / Top-level chips; they belong to the skeleton (U6.5).
    expect(screen.queryByText("Stack")).not.toBeInTheDocument();
    expect(screen.queryByText("Top-level folders")).not.toBeInTheDocument();

    // Diagram with legend and a screen-reader text alternative.
    expect(screen.getByTestId("mermaid").textContent).toContain("classDef entry");
    const legend = screen.getByRole("list", { name: "Diagram legend" });
    expect(legend).toHaveTextContent("entry");
    expect(legend).toHaveTextContent("external service");
    expect(screen.getByText("Diagram description: client calls server.ts")).toBeInTheDocument();

    // Open goes to the GitHub blob at the tour's commit in a new tab.
    const open = screen.getByRole("link", { name: "Open src/server.ts on GitHub" });
    expect(open).toHaveAttribute("href", "https://github.com/acme/payments-api/blob/sha1/src/server.ts");
    expect(open).toHaveAttribute("target", "_blank");
    expect(screen.getByRole("link", { name: "Open src/api/public/index.ts on GitHub" })).toBeInTheDocument();

    expect(screen.getByText("Add a /health probe")).toBeInTheDocument();
    expect(screen.getByText("Low complexity")).toBeInTheDocument();

    // Copy a run step: exact command, visible "Copied".
    fireEvent.click(screen.getByRole("button", { name: "Copy step 2" }));
    expect(writeText).toHaveBeenCalledWith("pnpm dev");
    expect(await screen.findByText("Copied")).toBeInTheDocument();
  });

  it("collapses a section, copies section and page links", async () => {
    renderView();
    const toggle = screen.getByRole("button", { name: "Collapse Critical paths" });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(toggle);
    const expand = screen.getByRole("button", { name: "Expand Critical paths" });
    expect(expand).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("link", { name: "Open src/server.ts on GitHub" })).not.toBeInTheDocument();
    fireEvent.click(expand);
    expect(screen.getByRole("link", { name: "Open src/server.ts on GitHub" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Copy link to Critical paths" }));
    expect(writeText).toHaveBeenLastCalledWith(`${window.location.origin}${window.location.pathname}#critical-paths`);
    expect(await screen.findByText("Link copied")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Share link" }));
    expect(writeText).toHaveBeenLastCalledWith(`${window.location.origin}${window.location.pathname}`);
    expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument();
  });

  it("scrolls to the section named in the URL anchor", async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    window.location.hash = "#reading-path";
    renderView();
    await waitFor(() => expect(scroll).toHaveBeenCalled());
    expect(scroll.mock.contexts[0]).toBe(document.getElementById("reading-path"));
  });

  it("shows failure, skeleton, stale, incomplete and empty-section states", () => {
    h.query = query(
      stateOf({
        tour: {
          ...TOUR,
          status: "skeleton",
          reason: "model call failed",
          model: null,
          cost_usd: null,
          dropped_count: 0,
          sections: {
            ...TOUR.sections,
            architecture: { ...TOUR.sections.architecture, prose: null, diagram: { mermaid: "BROKEN", text_alternative: "x" } },
            critical_paths: { incomplete_reason: "index partial", empty_reason: null, items: [] },
            first_tasks: { incomplete_reason: null, empty_reason: "model_required", items: [] },
          },
        },
        index: { indexed: true, status: "full", reason: null, commit_sha: "sha2", files_indexed: 12450 },
        generation: { running: false, job_id: null, last_error: "provider timeout", last_error_at: null },
      }),
    );
    renderView();

    expect(screen.getByText(/^Generated from index of 12,450 files · last refreshed [^·]+$/)).toBeInTheDocument();
    expect(screen.queryByText(/dropped as unverified/)).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("The last generation failed: provider timeout");
    expect(screen.getByText(/Skeleton tour: model call failed\./)).toBeInTheDocument();
    expect(screen.getByText("The index was updated after this tour was generated")).toBeInTheDocument();
    expect(screen.getByText("index incomplete: index partial")).toBeInTheDocument();
    expect(screen.getByText("No critical paths found in the index.")).toBeInTheDocument();
    expect(screen.getByText(/needs the model's answer/)).toBeInTheDocument();
    // Diagram failed in the browser → diagram and legend hidden.
    expect(screen.queryByRole("list", { name: "Diagram legend" })).not.toBeInTheDocument();
    // Skeleton architecture (no prose) shows the detected stack and top-level folders (AC-27).
    expect(screen.getByText("Stack")).toBeInTheDocument();
    expect(screen.getByText("Node")).toBeInTheDocument();
    expect(screen.getByText("Top-level folders")).toBeInTheDocument();
    expect(screen.getByText("src/")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    const stale = screen.getByText("The index was updated after this tour was generated").parentElement!;
    fireEvent.click(within(stale).getByRole("button", { name: "Regenerate" }));
    expect(h.generate.mutate).toHaveBeenCalledTimes(2);
  });

  it("keeps the tour while a job runs, with Regenerate disabled", () => {
    h.query = query(stateOf({ generation: { running: true, job_id: "j1", last_error: "old", last_error_at: null } }));
    renderView();
    expect(screen.getByRole("status")).toHaveTextContent("Generating a new tour");
    expect(screen.getByRole("button", { name: "Generating…" })).toBeDisabled();
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(screen.queryByText(/last generation failed/)).not.toBeInTheDocument();
  });
});

describe("OnboardingTourView — links and clipboard edge cases", () => {
  it("expands a collapsed section when its TOC entry is clicked", () => {
    renderView();
    fireEvent.click(screen.getByRole("button", { name: "Collapse Critical paths" }));
    expect(screen.queryByRole("link", { name: "Open src/server.ts on GitHub" })).not.toBeInTheDocument();
    const toc = screen.getByRole("navigation", { name: "On this page" });
    fireEvent.click(within(toc).getByRole("link", { name: "Critical paths" }));
    expect(screen.getByRole("link", { name: "Open src/server.ts on GitHub" })).toBeInTheDocument();
  });

  it("does not show Copied when the clipboard write is rejected", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    renderView();
    fireEvent.click(screen.getByRole("button", { name: "Copy step 1" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("pnpm install"));
    await Promise.resolve();
    expect(screen.queryByText("Copied")).not.toBeInTheDocument();
  });
});

describe("OnboardingTourView — page states", () => {
  it("loading, then load error with retry", () => {
    h.query = query(undefined, { error: new Error("boom") });
    renderView();
    expect(screen.getByText("Couldn’t load the onboarding tour")).toBeInTheDocument();
    expect(screen.getByText("boom")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(h.refetch).toHaveBeenCalled();
  });

  it("no tour: Generate starts a job; a failed start shows the error", () => {
    h.query = query(stateOf({ tour: null }));
    h.generate = { mutate: vi.fn(), isPending: false, isError: true, error: new Error("Too many requests") };
    renderView();
    expect(screen.getByText("No tour yet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Generate tour" }));
    expect(h.generate.mutate).toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn’t start generation: Too many requests");
  });

  it("no tour while generating: shows Generating… without a Generate button", () => {
    h.query = query(stateOf({ tour: null, generation: { running: true, job_id: "j1", last_error: null, last_error_at: null } }));
    renderView();
    expect(screen.getByText("Generating…")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Generate tour" })).not.toBeInTheDocument();
  });

  it("not indexed: Generate disabled, Resync starts indexing", () => {
    h.query = query(
      stateOf({
        tour: null,
        index: { indexed: false, status: null, reason: null, commit_sha: null, files_indexed: 0 },
      }),
    );
    renderView();
    expect(screen.getByText("This repository is not indexed yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Generate tour" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Resync" }));
    expect(h.resync.mutate).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Indexing…" })).toBeDisabled();
  });
});
