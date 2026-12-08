import { describe, it, expect } from "vitest";
import type { ProjectContextEntry, ProjectDoc } from "@devdigest/shared";
import {
  attachCounts,
  buildRows,
  matchesFilter,
  moveAttached,
  planWarnings,
  rowTokens,
  splitPath,
  toggleAttached,
} from "./helpers";

const doc = (path: string, tokens: number | null = 10): ProjectDoc => ({
  path,
  category: "specs",
  size_bytes: 100,
  tokens,
  truncated: false,
  unreadable: null,
});

const entry = (path: string, over: Partial<ProjectContextEntry> = {}): ProjectContextEntry => ({
  path,
  source_kind: "agent",
  source_name: "Security",
  commit_sha: "abc",
  tokens: 50,
  truncated: false,
  status: "sent",
  ...over,
});

describe("project-docs-picker helpers", () => {
  it("splits a path into file name and folder, including non-ASCII and root files", () => {
    expect(splitPath("specs/api/public-api.md")).toEqual({ name: "public-api.md", folder: "specs/api/" });
    expect(splitPath("README.md")).toEqual({ name: "README.md", folder: "" });
    expect(splitPath("docs/архітектура.md")).toEqual({ name: "архітектура.md", folder: "docs/" });
  });

  it("puts attached paths first in send order, keeps missing ones, then the rest of the scan", () => {
    const rows = buildRows([doc("a.md"), doc("b.md"), doc("c.md")], ["c.md", "gone.md", "a.md"], ["gone.md"]);
    expect(rows.map((r) => [r.path, r.attached, r.missing, r.attachIndex])).toEqual([
      ["c.md", true, false, 0],
      ["gone.md", true, true, 1],
      ["a.md", true, false, 2],
      ["b.md", false, false, -1],
    ]);
  });

  it("ticks append, unticks remove, moves stay in range", () => {
    expect(toggleAttached(["a"], "b", true)).toEqual(["a", "b"]);
    expect(toggleAttached(["a", "b"], "a", false)).toEqual(["b"]);
    const same = ["a"];
    expect(toggleAttached(same, "a", true)).toBe(same);
    expect(moveAttached(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveAttached(same, 0, 1)).toBe(same);
  });

  it("filters by path case-insensitively", () => {
    expect(matchesFilter("specs/Public-API.md", "public")).toBe(true);
    expect(matchesFilter("docs/x.md", "specs")).toBe(false);
    expect(matchesFilter("docs/x.md", "  ")).toBe(true);
  });

  it("counts a doc attached by the agent and a skill twice", () => {
    const counts = attachCounts(["a.md"], [{ path: "a.md", skill_id: "s1", skill_name: "rubric" }]);
    expect(counts.get("a.md")).toBe(2);
  });

  it("reads truncate and skip warnings from the plan, and prefers planned tokens", () => {
    const plan = [
      entry("big.md", { truncated: true, tokens: 8000 }),
      entry("late.md", { status: "skipped", skip_reason: "budget", tokens: 9000 }),
      entry("bin.md", { status: "skipped", skip_reason: "binary", tokens: null }),
    ];
    expect(planWarnings(plan)).toEqual({
      truncated: ["big.md"],
      skipped: [
        { path: "late.md", reason: "budget" },
        { path: "bin.md", reason: "binary" },
      ],
    });
    const [row] = buildRows([doc("big.md", 12000)], ["big.md"], []);
    expect(rowTokens(row!, new Map(plan.map((e) => [e.path, e])))).toBe(8000);
    expect(rowTokens(row!, new Map())).toBe(12000);
  });
});
