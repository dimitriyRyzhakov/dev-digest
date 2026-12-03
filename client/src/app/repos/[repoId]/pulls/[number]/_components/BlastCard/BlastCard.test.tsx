import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import blastMessages from "@messages/en/blast.json";
import type { BlastRadius } from "@/lib/types";
import { BlastCard } from "./BlastCard";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** Route the mocked fetch by URL + method; records every call. */
function mockApi(blast: BlastRadius | "error") {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    if (url.endsWith("/pulls/pr1/blast")) {
      return blast === "error" ? json({ error: { code: "internal", message: "boom" } }, 500) : json(blast);
    }
    if (url.endsWith("/pulls/pr1/history")) return json({ history: [] });
    if (url.endsWith("/repos/repo1/resync") && method === "POST") return json({ status: "queued" });
    return json({});
  });
}

const calls = (spy: ReturnType<typeof mockApi>, suffix: string, method = "GET") =>
  spy.mock.calls.filter(
    ([u, init]) => String(u).endsWith(suffix) && ((init as RequestInit | undefined)?.method ?? "GET") === method,
  ).length;

function renderCard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ blast: blastMessages }}>
        <BlastCard prId="pr1" repoId="repo1" repoFullName="acme/web" headSha="abc123" />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

const full: BlastRadius = {
  changed_symbols: [
    { name: "charge", file: "src/pay.ts", kind: "function" },
    { name: "unused", file: "src/util.ts", kind: "function" },
  ],
  downstream: [
    {
      symbol: "charge",
      callers: [
        { name: "checkout", file: "src/api/checkout.ts", line: 12 },
        { name: "retry", file: "src/jobs/retry.ts", line: 4 },
      ],
      endpoints_affected: ["POST /checkout"],
      crons_affected: ["retry-payments"],
    },
  ],
  summary: "2 changed symbols, 2 callers, 1 endpoints, 1 cron affected.",
  degraded: false,
};

describe("BlastCard", () => {
  it("shows stats and the tree by default, and switches to the graph", async () => {
    mockApi(full);
    renderCard();
    const stats = await screen.findByTestId("blast-stats");
    expect(stats).toHaveTextContent("2symbols");
    expect(stats).toHaveTextContent("2callers");
    expect(stats).toHaveTextContent("1endpoint");
    expect(stats).not.toHaveTextContent("1endpoints");
    expect(stats).toHaveTextContent("1cron");
    expect(stats).not.toHaveTextContent("1crons");
    expect(screen.getByRole("link", { name: "src/api/checkout.ts:12" })).toBeInTheDocument();
    expect(screen.queryByRole("note")).not.toBeInTheDocument();

    const toggle = screen.getByRole("group", { name: "Blast radius view" });
    expect(within(toggle).getByRole("button", { name: "Tree" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(toggle).getByRole("button", { name: "Graph" }));
    expect(screen.getByRole("img", { name: "Blast radius graph" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "src/api/checkout.ts:12" })).not.toBeInTheDocument();
  });

  it("shows the no-callers text with the symbol count when nothing is downstream", async () => {
    mockApi({ changed_symbols: full.changed_symbols, downstream: [], summary: "" });
    renderCard();
    expect(await screen.findByText("2 changed symbols, no downstream callers found.")).toBeInTheDocument();
  });

  it("shows the degraded reason with Resync, which POSTs a resync and refetches the blast radius", async () => {
    const spy = mockApi({ ...full, degraded: true, reason: "index_partial" });
    renderCard();
    const note = await screen.findByRole("note");
    expect(note).toHaveTextContent("Index partial: results may be incomplete");
    // data still shows next to the badge
    expect(screen.getByRole("link", { name: "src/api/checkout.ts:12" })).toBeInTheDocument();
    expect(calls(spy, "/pulls/pr1/blast")).toBe(1);

    fireEvent.click(within(note).getByRole("button", { name: "Resync" }));
    await waitFor(() => expect(calls(spy, "/repos/repo1/resync", "POST")).toBe(1));
    await waitFor(() => expect(calls(spy, "/pulls/pr1/blast")).toBe(2));
  });

  it("keeps the card with a muted error text when the request fails", async () => {
    mockApi("error");
    renderCard();
    expect(await screen.findByText("Could not load the blast radius.")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Blast radius" })).toBeInTheDocument();
  });
});
