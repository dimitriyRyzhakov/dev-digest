import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { FindingRecord } from "@devdigest/shared";
import messages from "@messages/en/prReview.json";
import evalMessages from "@messages/en/eval.json";
import { FindingCard } from "./FindingCard";

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function jsonRes(status: number, body: unknown) {
  return Promise.resolve({
    ok: status < 400,
    status,
    statusText: "x",
    json: () => Promise.resolve(body),
  } as Response);
}

const FINDING: FindingRecord = {
  id: "f1",
  severity: "CRITICAL",
  category: "security",
  title: "Hardcoded Stripe secret key",
  file: "src/config.ts",
  start_line: 11,
  end_line: 11,
  rationale: "A **live** Stripe key is committed in source.",
  suggestion: "Move the key to an environment variable.",
  confidence: 0.95,
  kind: "finding",
  trifecta_components: null,
  evidence: null,
  review_id: "r1",
  accepted_at: null,
  dismissed_at: null,
};

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <NextIntlClientProvider locale="en" messages={{ prReview: messages, eval: evalMessages }}>
        {ui}
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe("FindingCard (smoke, both themes)", () => {
  (["dark", "light"] as const).forEach((theme) => {
    it(`renders severity + file:line + rationale in ${theme}`, () => {
      renderWithIntl(
        <div data-theme={theme}>
          <FindingCard f={FINDING} defaultExpanded onAction={() => {}} />
        </div>,
      );
      expect(screen.getByText("Hardcoded Stripe secret key")).toBeInTheDocument();
      expect(screen.getByText("src/config.ts:11")).toBeInTheDocument();
      // category label is shown alongside the severity badge
      expect(screen.getByText("security")).toBeInTheDocument();
    });
  });

  it("inline hides the file:line meta row; collapsed card is the title row only", () => {
    renderWithIntl(<FindingCard f={FINDING} variant="inline" onAction={() => {}} />);
    expect(screen.getByText("Hardcoded Stripe secret key")).toBeInTheDocument();
    expect(screen.queryByText("src/config.ts:11")).toBeNull();
    expect(screen.queryByText("Accept")).toBeNull();
  });

  it("default (not inline) keeps the file:line meta row", () => {
    renderWithIntl(<FindingCard f={FINDING} onAction={() => {}} />);
    expect(screen.getByText("src/config.ts:11")).toBeInTheDocument();
  });

  it("fires accept/dismiss actions", () => {
    const onAction = vi.fn();
    renderWithIntl(<FindingCard f={FINDING} defaultExpanded onAction={onAction} />);
    fireEvent.click(screen.getByText("Accept"));
    expect(onAction).toHaveBeenCalledWith("accept");
    fireEvent.click(screen.getByText("Dismiss"));
    expect(onAction).toHaveBeenCalledWith("dismiss");
  });
});

describe("FindingCard Learn button", () => {
  it("is absent by default and disabled with an explanation when shown", () => {
    renderWithIntl(<FindingCard f={FINDING} defaultExpanded />);
    expect(screen.queryByRole("button", { name: "Learn" })).toBeNull();
    cleanup();
    renderWithIntl(<FindingCard f={FINDING} defaultExpanded variant="multi-agent" />);
    const learn = screen.getByRole("button", { name: "Learn" });
    expect(learn).toBeDisabled();
    expect(learn).toHaveAttribute("title", "Learn needs the Memory feature, which is not available yet");
  });
});

describe("FindingCard eval case action", () => {
  it("is disabled with an explanation until the finding is triaged", () => {
    renderWithIntl(<FindingCard f={FINDING} defaultExpanded />);
    // Untriaged finding: button disabled and hint visible (AC-4).
    expect(screen.getByRole("button", { name: "Turn into eval case" })).toBeDisabled();
    expect(screen.getByText("Accept or dismiss this finding first")).toBeInTheDocument();
  });

  it("opens the editor with the draft for an accepted finding", async () => {
    fetchMock.mockImplementation((url: string) =>
      String(url).includes("eval-draft")
        ? jsonRes(200, {
            agent_id: "ag1",
            name: "Draft name",
            input_diff: "diff --git a/x b/x",
            expectations: [],
          })
        : jsonRes(200, [{ id: "ag1", name: "Security Reviewer" }]),
    );
    renderWithIntl(<FindingCard f={{ ...FINDING, accepted_at: "2026-01-01T00:00:00Z" }} defaultExpanded />);
    fireEvent.click(screen.getByRole("button", { name: "Turn into eval case" }));
    // Draft loaded: editor opens prefilled with the draft name (AC-1).
    await waitFor(() => expect(screen.getByDisplayValue("Draft name")).toBeInTheDocument());
  });

  it("shows the 422 reason inline", async () => {
    fetchMock.mockImplementation(() =>
      jsonRes(422, { error: { code: "validation_error", message: "the cited file has no diff to replay" } }),
    );
    renderWithIntl(<FindingCard f={{ ...FINDING, dismissed_at: "2026-01-01T00:00:00Z" }} defaultExpanded />);
    fireEvent.click(screen.getByRole("button", { name: "Turn into eval case" }));
    // Server reason is surfaced inline (AC-6).
    expect(await screen.findByText(/no diff to replay/i)).toBeInTheDocument();
  });
});
