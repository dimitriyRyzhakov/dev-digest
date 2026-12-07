import { describe, it, expect } from "vitest";
import type { TourSections } from "@devdigest/shared";
import { isSectionEmpty, repoShortName, sectionAnchor, sectionFromHash, stepFromCopyKey, toggled, tourUrl } from "./helpers";

const notes = { incomplete_reason: null, empty_reason: null };
const EMPTY: TourSections = {
  architecture: { ...notes, prose: null, diagram: null, stack: [], top_level: [] },
  critical_paths: { ...notes, items: [] },
  run_locally: { ...notes, items: [] },
  reading_path: { ...notes, items: [] },
  first_tasks: { ...notes, items: [] },
};

describe("tour page helpers", () => {
  it("maps sections to anchors and back", () => {
    expect(sectionAnchor("critical_paths")).toBe("critical-paths");
    expect(sectionFromHash("#first-tasks")).toBe("first_tasks");
    expect(sectionFromHash("#nope")).toBeNull();
    expect(sectionFromHash("")).toBeNull();
  });

  it("builds local share URLs", () => {
    const loc = { origin: "http://localhost:3000", pathname: "/repos/r1/onboarding" };
    expect(tourUrl(loc)).toBe("http://localhost:3000/repos/r1/onboarding");
    expect(tourUrl(loc, "run_locally")).toBe("http://localhost:3000/repos/r1/onboarding#run-locally");
  });

  it("detects empty sections", () => {
    expect(isSectionEmpty(EMPTY, "architecture")).toBe(true);
    expect(isSectionEmpty({ ...EMPTY, architecture: { ...EMPTY.architecture, stack: ["Node"] } }, "architecture")).toBe(false);
    expect(isSectionEmpty(EMPTY, "run_locally")).toBe(true);
    expect(isSectionEmpty({ ...EMPTY, run_locally: { ...notes, items: [{ command: "make", comment: null }] } }, "run_locally")).toBe(
      false,
    );
  });

  it("small utilities", () => {
    expect(repoShortName("acme/payments-api")).toBe("payments-api");
    expect(repoShortName("solo")).toBe("solo");
    expect(stepFromCopyKey("step:3")).toBe(3);
    expect(stepFromCopyKey("share")).toBeNull();
    expect(stepFromCopyKey(null)).toBeNull();
    expect([...toggled(new Set(["a"]), "b")]).toEqual(["a", "b"]);
    expect([...toggled(new Set(["a"]), "a")]).toEqual([]);
  });
});
