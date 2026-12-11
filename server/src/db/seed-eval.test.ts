// Covers: seeded Security Reviewer eval fixtures (shape, validateCase, hunk-line grounding).
import { describe, it, expect } from "vitest";
import { SECURITY_EVAL_CASES } from "./seed-eval.js";
import { validateCase } from "../modules/evals/validation.js";

describe("SECURITY_EVAL_CASES", () => {
  it("has the AC-39 shape: >=8 cases, >=4 must_find, >=2 must_not_flag, unique names", () => {
    // Expect enough curated cases of each kind.
    expect(SECURITY_EVAL_CASES.length).toBeGreaterThanOrEqual(8);
    const has = (k: string) =>
      SECURITY_EVAL_CASES.filter((c) => c.expectations.some((e) => e.kind === k)).length;
    expect(has("must_find")).toBeGreaterThanOrEqual(4);
    expect(has("must_not_flag")).toBeGreaterThanOrEqual(2);
    // Names are the idempotency key, so they must be unique.
    expect(new Set(SECURITY_EVAL_CASES.map((c) => c.name)).size).toBe(SECURITY_EVAL_CASES.length);
  });

  it("every fixture passes validateCase and its lines fall inside a diff hunk", () => {
    for (const c of SECURITY_EVAL_CASES) {
      // validateCase must report no errors.
      expect(validateCase(c), c.name).toEqual([]);
      const total = Number(/^@@ -0,0 \+1,(\d+) @@$/m.exec(c.input_diff)?.[1]);
      for (const e of c.expectations) {
        // Expectation lines must lie within the single added hunk.
        expect(e.end_line, c.name).toBeLessThanOrEqual(total);
      }
    }
  });
});
