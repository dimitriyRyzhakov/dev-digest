import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import blast from "@messages/en/blast.json";
import type { PrHistory } from "@/lib/types";
import { PriorPrs } from "./PriorPrs";
import { shortDate } from "./helpers";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function mockHistory(body: PrHistory) {
  return vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } }),
  );
}

function renderPrior() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ blast }}>
        <PriorPrs prId="pr1" />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe("PriorPrs", () => {
  it("renders nothing when the history is empty", async () => {
    const fetchSpy = mockHistory({ history: [] });
    renderPrior();
    await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    expect(String(fetchSpy.mock.calls[0]?.[0])).toMatch(/\/pulls\/pr1\/history$/);
    expect(screen.queryByTestId("prior-prs")).not.toBeInTheDocument();
  });

  it("shows a count badge and expands to #N title, author · date and notes as plain text", async () => {
    mockHistory({
      history: [
        {
          pr_number: 41,
          title: "Fix <b>retry</b> loop",
          merged_at: "2026-11-01T10:00:00Z",
          author: "octo",
          files_overlap: ["src/pay.ts", "src/jobs/retry.ts"],
          notes: "Retries now back off.",
        },
        {
          pr_number: 17,
          title: "Add payments",
          merged_at: "2026-10-02T10:00:00Z",
          author: "cat",
          files_overlap: ["src/pay.ts"],
          notes: "",
        },
      ],
    });
    renderPrior();
    const toggle = await screen.findByRole("button", { name: /Prior PRs touching these files/ });
    expect(toggle).toHaveTextContent("2");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("#41")).not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(screen.getByText("#41")).toBeInTheDocument();
    expect(screen.getByText("Fix <b>retry</b> loop")).toBeInTheDocument();
    expect(screen.getByText("octo · 2026-11-01 · 2 shared files")).toBeInTheDocument();
    expect(screen.getByText("Retries now back off.")).toBeInTheDocument();
    expect(screen.getByText("#17")).toBeInTheDocument();
  });
});

describe("shortDate", () => {
  it("formats ISO as YYYY-MM-DD and passes through unparsable text", () => {
    expect(shortDate("2026-11-01T10:00:00Z")).toBe("2026-11-01");
    expect(shortDate("not a date")).toBe("not a date");
  });
});
