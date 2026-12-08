import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import onboardingMessages from "@messages/en/onboarding.json";
import { RunStepsList } from "./RunStepsList";

const ITEMS = [
  { command: "pnpm install", comment: null },
  { command: "cp .env.example .env", comment: "add keys" },
];

function renderList(copiedIndex: number | null, onCopy = vi.fn()) {
  render(
    <NextIntlClientProvider locale="en" messages={{ onboarding: onboardingMessages }}>
      <RunStepsList items={ITEMS} copiedIndex={copiedIndex} onCopy={onCopy} />
    </NextIntlClientProvider>,
  );
  return onCopy;
}

afterEach(cleanup);

describe("RunStepsList", () => {
  it("numbers the commands and copies the command text without its comment", () => {
    const onCopy = renderList(null);
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByText(/# add keys/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Copy step 2" }));
    expect(onCopy).toHaveBeenCalledWith(1, "cp .env.example .env");
    expect(screen.queryByText("Copied")).not.toBeInTheDocument();
  });

  it("shows Copied only on the copied step", () => {
    renderList(0);
    expect(screen.getByRole("button", { name: "Copy step 1" })).toHaveTextContent("Copied");
    expect(screen.getByRole("button", { name: "Copy step 2" })).not.toHaveTextContent("Copied");
  });
});
