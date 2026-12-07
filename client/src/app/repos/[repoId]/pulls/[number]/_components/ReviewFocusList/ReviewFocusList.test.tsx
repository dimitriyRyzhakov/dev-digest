/**
 * ReviewFocusList — `file:line — reason` (or `file — reason`) in the stored
 * order; a click on a PR file's reference calls onOpenFile with file + line.
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import briefMessages from "@messages/en/brief.json";
import type { ReviewFocusItem } from "@devdigest/shared";
import type { BriefNav } from "../BriefFileRef";
import { ReviewFocusList } from "./ReviewFocusList";

afterEach(cleanup);

const ITEMS: ReviewFocusItem[] = [
  { file: "src/config.ts", line: 12, reason: "live Stripe key committed in plaintext" },
  { file: "src/api/users.ts", line: null, reason: "N+1 query under the new limiter" },
];

function renderList(items: ReviewFocusItem[], onOpenFile = vi.fn()) {
  const nav: BriefNav = {
    prFiles: new Set(["src/config.ts", "src/api/users.ts"]),
    repoFullName: "acme/api",
    headSha: "abc1234",
    onOpenFile,
  };
  render(
    <NextIntlClientProvider locale="en" messages={{ brief: briefMessages }}>
      <ReviewFocusList items={items} nav={nav} />
    </NextIntlClientProvider>,
  );
  return onOpenFile;
}

describe("ReviewFocusList", () => {
  it("renders items as `ref — reason` in the stored order; a click opens the file at the line", () => {
    const onOpenFile = renderList(ITEMS);
    const rows = within(screen.getByRole("list")).getAllByRole("listitem");
    // one inline line per item: bullet, then `ref — reason` (design 1/4)
    expect(rows.map((r) => r.textContent)).toEqual([
      "▸src/config.ts:12 — live Stripe key committed in plaintext",
      "▸src/api/users.ts — N+1 query under the new limiter",
    ]);
    expect(screen.getByText("2")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Open src/config.ts:12 in Files changed" }));
    expect(onOpenFile).toHaveBeenCalledWith("src/config.ts", 12);
    fireEvent.click(screen.getByRole("button", { name: "Open src/api/users.ts in Files changed" }));
    expect(onOpenFile).toHaveBeenLastCalledWith("src/api/users.ts", null);
  });

  it("an empty list says so", () => {
    renderList([]);
    expect(screen.getByText("No review focus items.")).toBeInTheDocument();
  });
});
