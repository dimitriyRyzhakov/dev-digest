import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import blast from "@messages/en/blast.json";
import type { DownstreamImpact } from "@/lib/types";
import { BlastTree } from "./BlastTree";

afterEach(cleanup);

const downstream: DownstreamImpact[] = [
  {
    symbol: "charge",
    callers: [
      { name: "checkout", file: "src/api/checkout.ts", line: 12 },
      { name: "retry", file: "src/jobs/retry.ts", line: 4 },
    ],
    endpoints_affected: ["POST /checkout"],
    crons_affected: ["retry-payments"],
  },
  {
    symbol: "refund",
    callers: [{ name: "refundRoute", file: "src/api/refund.ts", line: 8 }],
    endpoints_affected: [],
    crons_affected: [],
  },
];

function renderTree(repoFullName: string | null = "acme/web") {
  return render(
    <NextIntlClientProvider locale="en" messages={{ blast }}>
      <BlastTree downstream={downstream} uncalled={["unused"]} repoFullName={repoFullName} headSha="abc123" />
    </NextIntlClientProvider>,
  );
}

describe("BlastTree", () => {
  it("opens the first group, links callers to GitHub at the head sha and toggles groups", () => {
    renderTree();
    const charge = screen.getByRole("button", { name: "Show or hide callers of charge" });
    const refund = screen.getByRole("button", { name: "Show or hide callers of refund" });
    expect(charge).toHaveAttribute("aria-expanded", "true");
    expect(refund).toHaveAttribute("aria-expanded", "false");
    expect(within(charge).getByText("2 callers")).toBeInTheDocument();
    expect(within(refund).getByText("1 caller")).toBeInTheDocument();

    const link = screen.getByRole("link", { name: "src/api/checkout.ts:12" });
    expect(link).toHaveAttribute("href", "https://github.com/acme/web/blob/abc123/src/api/checkout.ts#L12");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    // cut at the start so `:line` stays visible
    expect(link).toHaveStyle({ direction: "rtl" });
    expect(within(link).getByText("src/api/checkout.ts:12")).toHaveAttribute("dir", "ltr");
    expect(screen.getByText("checkout")).toBeInTheDocument();
    expect(screen.queryByText("src/api/refund.ts:8")).not.toBeInTheDocument();

    fireEvent.click(refund);
    expect(refund).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("link", { name: "src/api/refund.ts:8" })).toBeInTheDocument();

    fireEvent.click(charge);
    expect(charge).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("src/api/checkout.ts:12")).not.toBeInTheDocument();
  });

  it("shows endpoint and cron chips as separate groups and the symbols without callers", () => {
    renderTree();
    const endpoints = screen.getByRole("group", { name: "Endpoints" });
    const crons = screen.getByRole("group", { name: "Cron / jobs" });
    expect(within(endpoints).getByText("POST /checkout")).toBeInTheDocument();
    expect(within(crons).getByText("retry-payments")).toBeInTheDocument();
    expect(within(endpoints).queryByText("retry-payments")).not.toBeInTheDocument();
    expect(screen.getByText("No callers found for: unused")).toBeInTheDocument();
  });

  it("renders callers as plain text when the repo name is unknown", () => {
    renderTree(null);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByText("src/api/checkout.ts:12")).toBeInTheDocument();
  });
});
