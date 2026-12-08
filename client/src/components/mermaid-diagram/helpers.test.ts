import { describe, expect, it } from "vitest";
import { fitScale, mermaidConfig } from "./helpers";

describe("mermaidConfig", () => {
  it("keeps mermaid defaults when no look is given (strict, dark, useMaxWidth only)", () => {
    const c = mermaidConfig(true);
    expect(c).toMatchObject({ startOnLoad: false, theme: "dark", securityLevel: "strict", flowchart: { useMaxWidth: true } });
    expect(c.flowchart).toEqual({ useMaxWidth: true });
    expect(c).not.toHaveProperty("themeVariables");
    expect(c).not.toHaveProperty("themeCSS");
  });

  it("maps a look into flowchart layout, theme variables and CSS; strict mode stays", () => {
    const c = mermaidConfig(false, {
      fontFamily: "mono",
      fontSize: 13,
      nodeSpacing: 20,
      rankSpacing: 22,
      padding: 8,
      diagramPadding: 4,
      curve: "step",
      htmlLabels: false,
      themeVariables: { lineColor: "#666" },
      themeCSS: ".edgeLabel{}",
    });
    expect(c.securityLevel).toBe("strict");
    expect(c.flowchart).toEqual({
      useMaxWidth: false,
      nodeSpacing: 20,
      rankSpacing: 22,
      padding: 8,
      diagramPadding: 4,
      curve: "step",
      htmlLabels: false,
    });
    expect(c.themeVariables).toEqual({ lineColor: "#666", fontFamily: "mono", fontSize: "13px" });
    expect(c.themeCSS).toBe(".edgeLabel{}");
    expect(c.fontFamily).toBe("mono");
  });
});

describe("fitScale", () => {
  it("is 1 when the diagram fits", () => {
    expect(fitScale(800, 600, 0.7)).toBe(1);
  });
  it("shrinks a wider diagram to the frame", () => {
    expect(fitScale(800, 1000, 0.7)).toBeCloseTo(0.8);
  });
  it("never goes below the floor (the frame scrolls instead)", () => {
    expect(fitScale(300, 1000, 0.7)).toBe(0.7);
  });
  it("is 1 for unknown sizes", () => {
    expect(fitScale(0, 1000, 0.7)).toBe(1);
    expect(fitScale(800, 0, 0.7)).toBe(1);
  });
});
