/**
 * BriefRiskList — risk title + `file[:line]`, severity as icon colour AND an
 * accessible name, expandable explanation, PR file → onOpenFile, blast-only
 * file → GitHub blob link at the head SHA.
 */
import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import briefMessages from "@messages/en/brief.json";
import type { BriefRisk } from "@devdigest/shared";
import type { BriefNav } from "../BriefFileRef";
import { BriefRiskList } from "./BriefRiskList";

afterEach(cleanup);

const RISKS: BriefRisk[] = [
  {
    title: "Auth surface touched",
    file: "src/middleware/ratelimit.ts",
    line: 12,
    severity: "high",
    explanation: "The limiter runs before auth, so anonymous traffic shares one bucket.",
  },
  {
    title: "Caller depends on the old signature",
    file: "src/server.ts",
    line: 88,
    severity: "low",
    explanation: "server.ts calls rateLimit() with two arguments.",
  },
];

function renderList(onOpenFile = vi.fn()) {
  const nav: BriefNav = {
    prFiles: new Set(["src/middleware/ratelimit.ts"]),
    repoFullName: "acme/api",
    headSha: "abc1234",
    onOpenFile,
  };
  render(
    <NextIntlClientProvider locale="en" messages={{ brief: briefMessages }}>
      <BriefRiskList risks={RISKS} nav={nav} />
    </NextIntlClientProvider>,
  );
  return onOpenFile;
}

describe("BriefRiskList", () => {
  it("shows each risk with severity name and ref; expanding reveals the explanation; PR file opens the diff", () => {
    const onOpenFile = renderList();

    expect(screen.getByText("Auth surface touched")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "High severity" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Low severity" })).toBeInTheDocument();

    expect(screen.queryByText(RISKS[0]!.explanation)).toBeNull();
    const toggles = screen.getAllByRole("button", { name: "Show explanation" });
    fireEvent.click(toggles[0]!);
    expect(screen.getByText(RISKS[0]!.explanation)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hide explanation" })).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(screen.getByRole("button", { name: "Open src/middleware/ratelimit.ts:12 in Files changed" }));
    expect(onOpenFile).toHaveBeenCalledWith("src/middleware/ratelimit.ts", 12);
  });

  it("edge cases: empty list, null line, no repo / SHA, URL-encoded path, model text stays plain", () => {
    const wrap = (ui: React.ReactElement) => (
      <NextIntlClientProvider locale="en" messages={{ brief: briefMessages }}>
        {ui}
      </NextIntlClientProvider>
    );
    const base: BriefNav = { prFiles: new Set(), repoFullName: "acme/api", headSha: "abc1234", onOpenFile: vi.fn() };
    const { rerender } = render(wrap(<BriefRiskList risks={[]} nav={base} />));
    expect(screen.getByText("No notable risks flagged.")).toBeInTheDocument();

    const risk = (over: Partial<BriefRisk>): BriefRisk => ({
      title: "t",
      file: "src/a b/#x?.ts",
      line: null,
      severity: "medium",
      explanation: "e",
      ...over,
    });
    // Blast-only file with no line: no #L fragment; path is URL-encoded.
    rerender(wrap(<BriefRiskList risks={[risk({})]} nav={base} />));
    const href = screen.getByRole("link", { name: "Open src/a b/#x?.ts on GitHub" }).getAttribute("href")!;
    expect(href).toBe("https://github.com/acme/api/blob/abc1234/src/a%20b/%23x%3F.ts");
    expect(href).not.toContain("#L");

    // Unknown repo / SHA: plain text, no link, no button.
    rerender(wrap(<BriefRiskList risks={[risk({ file: "src/z.ts", line: 3 })]} nav={{ ...base, repoFullName: null }} />));
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("src/z.ts:3")).toBeInTheDocument();

    // Model output is text, never markup.
    rerender(wrap(<BriefRiskList risks={[risk({ title: "<img src=x onerror=alert(1)>", explanation: "<b>hi</b>" })]} nav={base} />));
    expect(screen.getByText("<img src=x onerror=alert(1)>")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show explanation" }));
    expect(screen.getByText("<b>hi</b>")).toBeInTheDocument();
    expect(document.querySelector("img")).toBeNull();
    expect(document.querySelector("b")).toBeNull();
  });

  it("a blast-only file links to GitHub at the head SHA and line", () => {
    renderList();
    const link = screen.getByRole("link", { name: "Open src/server.ts:88 on GitHub" });
    expect(link).toHaveAttribute("href", "https://github.com/acme/api/blob/abc1234/src/server.ts#L88");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });
});
