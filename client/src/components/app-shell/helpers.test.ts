import { describe, it, expect } from "vitest";
import { activeKeyFor } from "./helpers";

describe("activeKeyFor", () => {
  it("highlights Onboarding Tour only on a repo's tour page", () => {
    expect(activeKeyFor("/repos/x/onboarding")).toBe("onboarding-tour");
    expect(activeKeyFor("/repos/x/onboarding/")).toBe("onboarding-tour");
  });

  it("does not highlight it on the Add repository screen", () => {
    expect(activeKeyFor("/onboarding")).toBe("");
  });

  it("does not match a path that only starts with onboarding", () => {
    expect(activeKeyFor("/repos/x/onboarding-old")).toBe("");
  });

  it("keeps the other repo sections", () => {
    expect(activeKeyFor("/repos/x/context")).toBe("context");
    expect(activeKeyFor("/repos/x/pulls/3")).toBe("pulls");
  });
});
