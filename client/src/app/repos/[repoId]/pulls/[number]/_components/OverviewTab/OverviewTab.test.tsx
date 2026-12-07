import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, within, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import prReviewMessages from "@messages/en/prReview.json";
import blastMessages from "@messages/en/blast.json";
import briefMessages from "@messages/en/brief.json";
import type { PrBrief, PrFile, ReviewRecord } from "@devdigest/shared";
import type { BlastRadius } from "@/lib/types";
import { OverviewTab } from "./OverviewTab";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

const blast: BlastRadius = {
  changed_symbols: [{ name: "charge", file: "src/pay.ts", kind: "function" }],
  downstream: [],
  summary: "1 changed symbol.",
  degraded: false,
};
/** BlastCard's visible empty-state line for `blast` above. */
const BLAST_EMPTY = "1 changed symbol, no downstream callers found.";

const BRIEF: PrBrief = {
  summary: "Adds rate limiting to the public API.",
  risks: [
    { title: "Auth surface touched", file: "src/pay.ts", line: 4, severity: "medium", explanation: "x" },
  ],
  review_focus: [{ file: "src/pay.ts", line: 4, reason: "the new limiter" }],
  head_sha: "abc123",
  missing_inputs: [],
  model: "gpt-4.1",
  cost_usd: 0.001,
  tokens_in: 1000,
  tokens_out: 200,
  generated_at: "2026-12-07T10:00:00Z",
};

/** API mocked at fetch: intent (none yet), blast, history, runs, brief. */
function mockApi(brief: PrBrief | null = null) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url.endsWith("/pulls/pr1/intent")) return json({ intent: null });
    if (url.endsWith("/pulls/pr1/blast")) return json(blast);
    if (url.endsWith("/pulls/pr1/history")) return json({ history: [] });
    if (url.endsWith("/pulls/pr1/runs")) return json([]);
    if (url.endsWith("/pulls/pr1/brief")) return json({ brief });
    return json({});
  });
}

const review: ReviewRecord = {
  id: "rev1",
  pr_id: "pr1",
  agent_id: "a1",
  run_id: "run1",
  agent_name: "Security Reviewer",
  kind: "review",
  verdict: "request_changes",
  summary: "Hardcoded secret introduced.",
  score: 42,
  model: "m",
  grounding: null,
  created_at: "2026-12-01T10:00:00Z",
  findings: [],
};

const FILES: PrFile[] = [{ path: "src/pay.ts", additions: 3, deletions: 1, patch: null }];

function renderTab(latestReview: ReviewRecord | null, onOpenFile = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider
        locale="en"
        messages={{ prReview: prReviewMessages, blast: blastMessages, brief: briefMessages }}
      >
        <OverviewTab
          prId="pr1"
          prBody="Adds rate limiting."
          repoId="repo1"
          repoFullName="acme/web"
          headSha="abc123"
          latestReview={latestReview}
          briefNav={{ files: FILES, onOpenFile }}
        />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return onOpenFile;
}

const follows = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("OverviewTab", () => {
  it("lays out the PR Brief (verdict inside), then Intent | Blast columns, then the description", async () => {
    mockApi();
    renderTab(review);

    const briefBlock = screen.getByRole("region", { name: "PR Brief" });
    const verdict = within(briefBlock).getByText("Request changes");
    expect(await within(briefBlock).findByRole("button", { name: "Generate brief" })).toBeInTheDocument();
    const intent = await screen.findByText("Intent is derived when a review runs");
    const blastCard = screen.getByRole("region", { name: "Blast radius" });
    expect(await within(blastCard).findByText(BLAST_EMPTY)).toBeInTheDocument();
    const description = screen.getByText("Adds rate limiting.");

    expect(follows(verdict, intent)).toBe(true);
    expect(follows(intent, blastCard)).toBe(true);
    expect(follows(blastCard, description)).toBe(true);
  });

  it("omits the verdict before the first review", async () => {
    mockApi();
    renderTab(null);

    expect(await screen.findByText(BLAST_EMPTY)).toBeInTheDocument();
    expect(screen.queryByText("Request changes")).not.toBeInTheDocument();
    expect(screen.getByText("Adds rate limiting.")).toBeInTheDocument();
  });

  it("a stored brief: verdict above the summary, Risk areas inside the Intent card, Review focus below the columns", async () => {
    mockApi(BRIEF);
    const onOpenFile = renderTab(review);

    const summary = await screen.findByText(BRIEF.summary);
    const verdict = screen.getByText("Request changes");
    const intentCard = await screen.findByTestId("intent-card");
    const risks = screen.getByRole("region", { name: "Risk areas" });
    // design 1/3: Risk areas sit in the Intent card under a divider, not in a card of their own
    expect(intentCard).toContainElement(risks);
    // design 1/3: the "PR Brief" title sits above the card, outside it
    const briefBlock = screen.getByRole("region", { name: "PR Brief" });
    expect(briefBlock.firstElementChild).toHaveTextContent("PR Brief");
    expect(briefBlock.firstElementChild).not.toContainElement(summary);
    const blastCard = screen.getByRole("region", { name: "Blast radius" });
    const focus = screen.getByRole("region", { name: "Review focus — read these first" });

    expect(follows(verdict, summary)).toBe(true);
    expect(follows(summary, risks)).toBe(true);
    expect(follows(risks, blastCard)).toBe(true);
    expect(follows(blastCard, focus)).toBe(true);
    expect(within(risks).getByText("Auth surface touched")).toBeInTheDocument();

    fireEvent.click(within(focus).getByRole("button", { name: "Open src/pay.ts:4 in Files changed" }));
    expect(onOpenFile).toHaveBeenCalledWith("src/pay.ts", 4);
  });
});
