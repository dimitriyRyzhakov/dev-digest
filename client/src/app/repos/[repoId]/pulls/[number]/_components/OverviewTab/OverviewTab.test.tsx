import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import prReviewMessages from "@messages/en/prReview.json";
import blastMessages from "@messages/en/blast.json";
import type { ReviewRecord } from "@devdigest/shared";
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

/** API mocked at fetch: intent (none yet), blast, history, runs. */
function mockApi() {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url.endsWith("/pulls/pr1/intent")) return json({ intent: null });
    if (url.endsWith("/pulls/pr1/blast")) return json(blast);
    if (url.endsWith("/pulls/pr1/history")) return json({ history: [] });
    if (url.endsWith("/pulls/pr1/runs")) return json([]);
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

function renderTab(latestReview: ReviewRecord | null) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ prReview: prReviewMessages, blast: blastMessages }}>
        <OverviewTab
          prId="pr1"
          prBody="Adds rate limiting."
          repoId="repo1"
          repoFullName="acme/web"
          headSha="abc123"
          latestReview={latestReview}
        />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe("OverviewTab", () => {
  it("lays out verdict, then Intent | Blast columns, then the description", async () => {
    mockApi();
    renderTab(review);

    const verdict = screen.getByText("Request changes");
    const intent = await screen.findByText("Intent is derived when a review runs");
    const blastCard = screen.getByRole("region", { name: "Blast radius" });
    expect(await within(blastCard).findByText(BLAST_EMPTY)).toBeInTheDocument();
    const description = screen.getByText("Adds rate limiting.");

    // DOM order: verdict row → Intent | Blast columns → description.
    const follows = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(verdict, intent)).toBe(true);
    expect(follows(intent, blastCard)).toBe(true);
    expect(follows(blastCard, description)).toBe(true);
  });

  it("omits the verdict row before the first review", async () => {
    mockApi();
    renderTab(null);

    expect(await screen.findByText(BLAST_EMPTY)).toBeInTheDocument();
    expect(screen.queryByText("Request changes")).not.toBeInTheDocument();
    expect(screen.getByText("Adds rate limiting.")).toBeInTheDocument();
  });
});
