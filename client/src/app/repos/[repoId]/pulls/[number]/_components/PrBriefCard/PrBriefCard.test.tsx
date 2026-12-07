/**
 * PrBriefCard — M5 PR Brief block: Generate when no brief, the generated brief
 * replaces the empty state without a reload, a failure shows the reason + Try
 * again and keeps the previous brief, stale marker, missing inputs, meta line.
 * API mocked at fetch; the card is fed by usePrBrief like OverviewTab does.
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import briefMessages from "@messages/en/brief.json";
import type { PrBrief } from "@devdigest/shared";
import { usePrBrief } from "@/lib/hooks/reviews";
import { PrBriefCard } from "./PrBriefCard";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const BRIEF: PrBrief = {
  summary: "Adds a Redis-backed rate limiter to the public API.",
  risks: [],
  review_focus: [],
  head_sha: "abc1234def",
  missing_inputs: ["no_intent", "specs_cut"],
  model: "gpt-4.1",
  cost_usd: 0.0021,
  tokens_in: 8200,
  tokens_out: 1300,
  generated_at: "2026-12-07T10:00:00Z",
};

/** GET answers `stored`; POST answers `post()` (a promise, so a test can hold it). */
function mockApi(stored: PrBrief | null, post: () => Promise<Response>) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
    if ((init as RequestInit | undefined)?.method === "POST") return post();
    return json({ brief: stored });
  });
}

const posts = (spy: ReturnType<typeof mockApi>) =>
  spy.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === "POST");

function Harness({ headSha }: { headSha: string }) {
  const { data, isLoading } = usePrBrief("pr1");
  return (
    <PrBriefCard prId="pr1" brief={data?.brief ?? null} loading={isLoading} headSha={headSha}>
      <div>verdict-slot</div>
    </PrBriefCard>
  );
}

function renderCard(headSha = "abc1234def") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ brief: briefMessages }}>
        <Harness headSha={headSha} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe("PrBriefCard", () => {
  it("no brief → Generate; a click POSTs once, shows a skeleton, then the summary, missing inputs and meta", async () => {
    let resolve: (r: Response) => void = () => {};
    const spy = mockApi(null, () => new Promise<Response>((r) => (resolve = r)));
    renderCard();

    expect(screen.getByText("verdict-slot")).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Generate brief" }));

    expect(await screen.findByRole("status", { name: "Generating brief…" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Generate brief" })).toBeNull();
    expect(posts(spy)).toHaveLength(1);
    expect(String(posts(spy)[0]![0])).toMatch(/\/pulls\/pr1\/brief$/);

    resolve(json({ brief: BRIEF }));
    expect(await screen.findByText(BRIEF.summary)).toBeInTheDocument();
    expect(screen.getByText("no intent")).toBeInTheDocument();
    expect(screen.getByText("attached specs cut")).toBeInTheDocument();
    expect(screen.getByText("gpt-4.1 · $0.0021 · 8.2K→1.3K tokens")).toBeInTheDocument();
    expect(screen.queryByText(/Generated for commit/)).toBeNull();
    expect(screen.getByRole("button", { name: "Regenerate brief" })).toBeEnabled();
    expect(posts(spy)).toHaveLength(1);
  });

  it("names every missing input in text (AC-22); a null cost and a matching SHA show no stale marker", async () => {
    const all: PrBrief["missing_inputs"] = [
      "no_intent",
      "intent_stale",
      "blast_unavailable",
      "blast_degraded",
      "no_changed_files",
      "specs_cut",
      "issue_cut",
      "description_cut",
      "callers_cut",
      "stats_cut",
    ];
    mockApi({ ...BRIEF, missing_inputs: all, cost_usd: null }, () => new Promise<Response>(() => {}));
    renderCard("abc1234def");

    expect(await screen.findByText(BRIEF.summary)).toBeInTheDocument();
    for (const text of [
      "no intent",
      "intent stale",
      "blast radius unavailable",
      "blast radius degraded",
      "no changed files",
      "attached specs cut",
      "issue text cut",
      "PR description cut",
      "blast callers cut",
      "per-file stats cut",
    ]) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
    expect(screen.queryByText(/Generated for commit/)).toBeNull();
    expect(screen.queryByText(/NaN|undefined|null/)).toBeNull();
  });

  it("model text is rendered as plain text, not markup", async () => {
    mockApi({ ...BRIEF, summary: "<script>alert(1)</script> **bold**" }, () => new Promise<Response>(() => {}));
    renderCard();
    expect(await screen.findByText("<script>alert(1)</script> **bold**")).toBeInTheDocument();
    expect(document.querySelector("script")).toBeNull();
    expect(document.querySelector("strong")).toBeNull();
  });

  it("AC-17: with a stored brief, refresh POSTs a new generation and the new brief replaces the shown one", async () => {
    const NEW_BRIEF: PrBrief = {
      ...BRIEF,
      summary: "Now also rewrites the limiter's key scheme.",
      head_sha: "fff9999",
      generated_at: "2026-12-07T11:00:00Z",
    };
    const spy = mockApi(BRIEF, async () => json({ brief: NEW_BRIEF }));
    renderCard("fff9999");

    expect(await screen.findByText(BRIEF.summary)).toBeInTheDocument();
    expect(posts(spy)).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Regenerate brief" }));

    expect(await screen.findByText(NEW_BRIEF.summary)).toBeInTheDocument();
    expect(screen.queryByText(BRIEF.summary)).toBeNull();
    expect(posts(spy)).toHaveLength(1);
    expect(String(posts(spy)[0]![0])).toMatch(/\/pulls\/pr1\/brief$/);
    expect(screen.queryByText(/Generated for commit/)).toBeNull();
  });

  it("refresh is disabled while running; a failure shows the reason + Try again and keeps the stale brief", async () => {
    let reject: (r: Response) => void = () => {};
    const spy = mockApi(BRIEF, () => new Promise<Response>((r) => (reject = r)));
    renderCard("fff9999");

    expect(await screen.findByText(BRIEF.summary)).toBeInTheDocument();
    expect(screen.getByText("Generated for commit abc1234")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Regenerate brief" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Regenerate brief" })).toBeDisabled());

    reject(json({ error: { code: "llm_error", message: "Brief generation failed; the previous brief is kept." } }, 502));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Brief generation failed: Brief generation failed; the previous brief is kept.");
    expect(screen.getByText(BRIEF.summary)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(posts(spy)).toHaveLength(2));
  });
});
