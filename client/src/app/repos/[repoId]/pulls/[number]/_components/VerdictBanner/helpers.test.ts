import { describe, it, expect } from "vitest";
import { countBlockers } from "./helpers";

describe("countBlockers", () => {
  it("counts CRITICAL findings that are not dismissed", () => {
    expect(
      countBlockers([
        { severity: "CRITICAL", dismissed_at: null },
        { severity: "CRITICAL", dismissed_at: null },
      ]),
    ).toBe(2);
  });

  it("excludes dismissed CRITICAL findings", () => {
    expect(
      countBlockers([
        { severity: "CRITICAL", dismissed_at: "2026-12-01T00:00:00Z" },
        { severity: "CRITICAL", dismissed_at: null },
      ]),
    ).toBe(1);
  });

  it("excludes other severities", () => {
    expect(
      countBlockers([
        { severity: "WARNING", dismissed_at: null },
        { severity: "SUGGESTION", dismissed_at: null },
      ]),
    ).toBe(0);
  });

  it("returns 0 for no findings", () => {
    expect(countBlockers([])).toBe(0);
  });
});
