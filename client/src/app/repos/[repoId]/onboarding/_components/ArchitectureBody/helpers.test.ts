import { describe, expect, it } from "vitest";
import { classDefLines, hasMermaidDirective, stripEdgeLabels, withNodeStyles } from "./helpers";

describe("withNodeStyles", () => {
  it("appends one classDef per node kind", () => {
    const out = withNodeStyles("flowchart LR\nA --> B\n");
    expect(out).not.toBeNull();
    expect(out!.startsWith("flowchart LR\nA --> B\n  classDef ")).toBe(true);
    expect(out!.match(/classDef /g)?.length).toBeGreaterThan(0);
  });

  it("drops edge labels but keeps nodes, classes and arrows (U6.8)", () => {
    const src = [
      "flowchart LR",
      'web["Web UI"]:::entry -->|HTTP| api["API"]:::layer',
      'api -->|SQL| db[("Postgres")]:::external',
      "api --- cache[Redis]:::external",
      "api -.->|async| q[Queue]",
      "a ==>|x y| b",
    ].join("\n");
    expect(stripEdgeLabels(src)).toBe(
      [
        "flowchart LR",
        'web["Web UI"]:::entry --> api["API"]:::layer',
        'api --> db[("Postgres")]:::external',
        "api --- cache[Redis]:::external",
        "api -.-> q[Queue]",
        "a ==> b",
      ].join("\n"),
    );
    const styled = withNodeStyles(src)!;
    expect(styled).not.toContain("|");
    expect(styled.startsWith('flowchart LR\nweb["Web UI"]:::entry --> api["API"]:::layer\n')).toBe(true);
  });

  it("only removes characters (never adds text) and leaves unlabelled charts unchanged", () => {
    const plain = 'flowchart TD\na["A"]:::entry --> b["B"]:::layer';
    expect(stripEdgeLabels(plain)).toBe(plain);
    const labelled = "flowchart LR\na -->|one| b\nb -->|two| c";
    const out = stripEdgeLabels(labelled);
    expect(out.length).toBeLessThan(labelled.length);
    // the output is a subsequence of the input: every character appears, in order
    let i = 0;
    for (const ch of out) {
      const at = labelled.indexOf(ch, i);
      expect(at).toBeGreaterThanOrEqual(0);
      i = at + 1;
    }
    expect(out).toBe("flowchart LR\na --> b\nb --> c");
  });

  it("refuses a directive even when it hides in an edge label (check runs before stripping)", () => {
    expect(withNodeStyles('flowchart LR\na -->|%%{init:{}}%%| b')).toBeNull();
  });

  it("styles nodes as outlined, rounded boxes, incl. nodes without a kind (U6.2)", () => {
    const lines = classDefLines();
    expect(lines.map((l) => l.trim().split(" ")[1])).toEqual(["default", "entry", "layer", "external"]);
    for (const l of lines) {
      expect(l).toContain("fill:transparent");
      expect(l).toContain("rx:6px,ry:6px");
    }
    expect(lines[1]).toContain("stroke:#d29922");
  });

  it.each([
    ["leading directive", '%%{init: {"securityLevel": "loose"}}%%\nflowchart LR\nA --> B'],
    ["directive after a comment prefix", 'flowchart LR\n%% x %%{init:{"themeCSS":"@import url(https://h/x.css)"}}%%\nA --> B'],
    ["directive in a label", 'flowchart LR\nA["%%{init:{}}%%"] --> B'],
    ["spaced directive", "flowchart LR\nA --> B\n%%  {init:{}}"],
  ])("refuses a chart with a %s (SEC-1)", (_name, src) => {
    expect(hasMermaidDirective(src)).toBe(true);
    expect(withNodeStyles(src)).toBeNull();
  });

  it("keeps plain comments", () => {
    expect(hasMermaidDirective("flowchart LR\n%% a comment\nA --> B")).toBe(false);
  });
});
