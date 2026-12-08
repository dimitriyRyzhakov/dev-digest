/**
 * Providers — global MutationCache error surfacing: a failing mutation toasts,
 * unless it opts out with `meta[SILENT_ERROR_META] = true` (inline error shown).
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { useMutation } from "@tanstack/react-query";
import { Providers } from "./providers";
import { SILENT_ERROR_META } from "./query-meta";

afterEach(() => {
  cleanup();
});

function FailingMutation({ silent, label }: { silent: boolean; label: string }) {
  const m = useMutation({
    mutationFn: async () => {
      throw new Error("boom: " + label);
    },
    meta: silent ? { [SILENT_ERROR_META]: true } : undefined,
  });
  return (
    <button onClick={() => m.mutate()}>
      {label}
      {m.isError ? " failed" : ""}
    </button>
  );
}

describe("Providers mutation error toasts", () => {
  it("a normal failing mutation toasts its message", async () => {
    render(
      <Providers>
        <FailingMutation silent={false} label="normal" />
      </Providers>,
    );
    fireEvent.click(screen.getByRole("button", { name: "normal" }));
    expect(await screen.findByText("boom: normal")).toBeInTheDocument();
  });

  it("a silent-meta failing mutation does not toast (while a normal one in the same tree does)", async () => {
    render(
      <Providers>
        <FailingMutation silent label="quiet" />
        <FailingMutation silent={false} label="loud" />
      </Providers>,
    );
    fireEvent.click(screen.getByRole("button", { name: "quiet" }));
    await screen.findByRole("button", { name: "quiet failed" });
    expect(screen.queryByText("boom: quiet")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "loud" }));
    expect(await screen.findByText("boom: loud")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("boom: quiet")).toBeNull());
  });
});
