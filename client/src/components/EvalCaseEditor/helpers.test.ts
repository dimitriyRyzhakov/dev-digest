// Covers: helpers.ts — expectation JSON validation, 422 path mapping, payload building.
import { describe, it, expect } from "vitest";
import { buildInput, existingCaseId, formatExpectations, mapFieldErrors, parseExpectations } from "./helpers";

const EXP = { kind: "must_find" as const, file: "a.ts", start_line: 1, end_line: 2 };

describe("parseExpectations", () => {
  it("accepts a valid list and rejects bad JSON or bad shape", () => {
    // Round-trip of a formatted list parses back as valid.
    expect(parseExpectations(formatExpectations([EXP])).ok).toBe(true);
    // Truncated JSON is invalid.
    expect(parseExpectations("[{").ok).toBe(false);
    // start_line > end_line violates the refinement.
    expect(parseExpectations(JSON.stringify([{ ...EXP, start_line: 5 }])).ok).toBe(false);
  });
});

describe("mapFieldErrors", () => {
  it("maps server paths to fields and collects unknown ones", () => {
    const r = mapFieldErrors([
      { path: "name", message: "n" },
      { path: "expectations[0].file", message: "e" },
      { path: "input_diff", message: "d" },
      { path: "weird", message: "w" },
    ]);
    // Known paths land on their form field; unknown ones are kept as generic.
    expect(r.fields).toEqual({ name: ["n"], expectations: ["e"], diff: ["d"] });
    expect(r.unmapped).toEqual(["w"]);
  });
});

describe("existingCaseId / buildInput", () => {
  it("reads the conflict id and builds a strict payload", () => {
    // 409 details expose existing_case_id.
    expect(existingCaseId({ existing_case_id: "c1" })).toBe("c1");
    expect(existingCaseId(null)).toBeUndefined();
    // Empty meta/notes are omitted; only allowed keys are present.
    expect(buildInput({ name: " n ", diff: "d", title: "", body: "", notes: "", expectations: [EXP] })).toEqual({
      name: "n",
      input_diff: "d",
      expectations: [EXP],
    });
  });
});
