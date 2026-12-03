import { describe, it, expect } from "vitest";
import type { DownstreamImpact } from "@/lib/types";
import { GRAPH } from "./constants";
import { layoutGraph, truncateLabel } from "./helpers";

const downstream: DownstreamImpact[] = [
  {
    symbol: "charge",
    callers: [
      { name: "checkout", file: "src/api/checkout.ts", line: 12 },
      { name: "retry", file: "src/jobs/retry.ts", line: 4 },
    ],
    endpoints_affected: ["POST /checkout"],
    crons_affected: ["retry-payments"],
  },
  {
    symbol: "refund",
    callers: [{ name: "checkout", file: "src/api/checkout.ts", line: 12 }],
    endpoints_affected: ["POST /checkout"],
    crons_affected: [],
  },
];

describe("layoutGraph", () => {
  it("puts symbols, callers and endpoints / crons in three columns, each node once", () => {
    const g = layoutGraph(downstream, GRAPH);
    const byKind = (k: string) => g.nodes.filter((n) => n.kind === k).map((n) => n.full);
    expect(byKind("symbol")).toEqual(["charge()", "refund()"]);
    expect(byKind("caller")).toEqual(["checkout — src/api/checkout.ts:12", "retry — src/jobs/retry.ts:4"]);
    // caller nodes draw the function name, the full `file:line` is only in `full` (<title>)
    expect(g.nodes.filter((n) => n.kind === "caller").map((n) => n.label)).toEqual(["checkout", "retry"]);
    expect(byKind("endpoint")).toEqual(["POST /checkout"]);
    expect(byKind("cron")).toEqual(["retry-payments"]);

    const xs = new Set(g.nodes.map((n) => `${n.kind === "endpoint" || n.kind === "cron" ? 2 : n.kind}:${n.x}`));
    expect(xs.size).toBe(3);
    // charge → 2 callers + 1 endpoint + 1 cron; refund → 1 caller + 1 endpoint
    expect(g.edges).toHaveLength(6);
    expect(g.edges.filter((e) => e.indirect)).toHaveLength(3);
    expect(g.edges.every((e) => e.path.startsWith("M ") && e.path.includes(" C "))).toBe(true);
    expect(g.height).toBeGreaterThan(0);
    // fits the half-width Overview column at scale 1
    expect(g.width).toBeGreaterThanOrEqual(400);
    expect(g.width).toBeLessThanOrEqual(560);
  });

  it("truncates long caller names at the end", () => {
    const g = layoutGraph(
      [
        {
          symbol: "s",
          callers: [{ name: "aVeryLongCallerFunctionName", file: "a.ts", line: 1 }],
          endpoints_affected: [],
          crons_affected: [],
        },
      ],
      GRAPH,
    );
    const caller = g.nodes.find((n) => n.kind === "caller")!;
    expect(caller.label).toHaveLength(GRAPH.maxLabel);
    expect(caller.label.endsWith("…")).toBe(true);
    expect(caller.full).toBe("aVeryLongCallerFunctionName — a.ts:1");
  });

  it("is empty with no downstream callers", () => {
    const g = layoutGraph(
      [{ symbol: "x", callers: [], endpoints_affected: ["GET /x"], crons_affected: [] }],
      GRAPH,
    );
    expect(g.nodes).toEqual([]);
    expect(g.edges).toEqual([]);
    expect(g.height).toBe(0);
  });
});

describe("truncateLabel", () => {
  it("keeps short text, cuts names at the end and paths at the start", () => {
    expect(truncateLabel("short", 10)).toBe("short");
    expect(truncateLabel("averyveryverylongname", 10)).toBe("averyvery…");
    expect(truncateLabel("src/deep/folder/file.ts:12", 12, true)).toBe("…/file.ts:12");
    expect(truncateLabel("src/deep/folder/file.ts:12", 12, true)).toHaveLength(12);
  });
});
