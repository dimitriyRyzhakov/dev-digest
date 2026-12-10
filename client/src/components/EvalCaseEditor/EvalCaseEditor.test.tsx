// Covers: EvalCaseEditor — draft/create flows, JSON validity gating, 422/409 error mapping, cancel.
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import messages from "../../../messages/en/eval.json";
import { EvalCaseEditor, type EvalCaseEditorProps } from "./EvalCaseEditor";

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const AGENTS = [{ id: "ag1", name: "Security Reviewer" }];
const EXP = { kind: "must_find" as const, file: "src/a.ts", start_line: 3, end_line: 4 };

function jsonRes(status: number, body: unknown) {
  return Promise.resolve({
    ok: status < 400,
    status,
    statusText: "x",
    json: () => Promise.resolve(body),
  } as Response);
}

function setup(props: Partial<EvalCaseEditorProps> = {}) {
  const onClose = vi.fn();
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
        <EvalCaseEditor
          mode="draft"
          agents={AGENTS}
          onClose={onClose}
          initial={{
            name: "suggested-name",
            input_diff: "--- a/src/a.ts\n+++ b/src/a.ts\n",
            expectations: [EXP],
            source_finding_id: "f1",
          }}
          {...props}
        />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { onClose };
}

describe("EvalCaseEditor", () => {
  it("shows the draft prefilled without any request, gates Save on agent and JSON validity, and cancels without fetch", () => {
    const { onClose } = setup();
    // Draft badge, must_find label and suggested name are visible; nothing was fetched.
    expect(screen.getByText("Draft")).toBeInTheDocument();
    expect(screen.getByText("Must find")).toBeInTheDocument();
    expect(screen.getByDisplayValue("suggested-name")).toBeInTheDocument();
    expect(screen.getByText("Source finding unavailable")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    // Without an agent Save is disabled; choosing one enables it.
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "ag1" } });
    expect(save).toBeEnabled();

    // Broken JSON flips the indicator and disables Save again.
    fireEvent.change(screen.getByLabelText("Expectations (JSON)"), { target: { value: "[{" } });
    expect(screen.getByText("invalid JSON")).toBeInTheDocument();
    expect(save).toBeDisabled();

    // Cancel closes without a request.
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows must_not_flag for a dismissed draft", () => {
    setup({ initial: { name: "n", input_diff: "d", expectations: [{ ...EXP, kind: "must_not_flag" }] } });
    // Expectation kind label is derived from the JSON.
    expect(screen.getByText("Must not flag")).toBeInTheDocument();
    expect(screen.queryByText("Must find")).not.toBeInTheDocument();
  });

  it("posts a manually created case", async () => {
    fetchMock.mockReturnValue(jsonRes(200, { id: "c1", agent_id: "ag1" }));
    const { onClose } = setup({
      mode: "create",
      agentId: "ag1",
      initial: { expectations: [EXP] },
    });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "my-case" } });
    fireEvent.change(screen.getByLabelText("Diff"), { target: { value: "--- a/x\n+++ b/x\n" } });
    fireEvent.click(screen.getByRole("tab", { name: "PR meta" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "T" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    // POST goes to the agent's eval-cases with name/diff/meta/expectations.
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain("/agents/ag1/eval-cases");
    expect(JSON.parse(init.body)).toEqual({
      name: "my-case",
      input_diff: "--- a/x\n+++ b/x\n",
      input_meta: { title: "T", body: null },
      expectations: [EXP],
    });
  });

  it("maps 422 details to field errors and 409 to an open-existing link", async () => {
    fetchMock.mockReturnValueOnce(
      jsonRes(422, { error: { code: "validation_error", message: "bad", details: [{ path: "name", message: "Name must not be empty" }] } }),
    );
    const { onClose } = setup({ mode: "create", agentId: "ag1", initial: { expectations: [EXP] } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    // Server message appears next to the field; modal stays open.
    expect(await screen.findByText("Name must not be empty")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    fetchMock.mockReturnValueOnce(
      jsonRes(409, { error: { code: "conflict", message: "dup", details: { existing_case_id: "c9" } } }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    // Conflict renders a link to the existing case.
    const link = await screen.findByRole("link", { name: "Open existing case" });
    expect(link).toHaveAttribute("href", "/eval/cases/c9");
  });
});
