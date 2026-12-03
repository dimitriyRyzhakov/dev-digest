import { describe, it, expect } from "vitest";
import type { BlastRadius } from "@/lib/types";
import { blastStats, symbolsWithoutCallers } from "./helpers";

const blast: BlastRadius = {
  changed_symbols: [
    { name: "charge", file: "src/pay.ts", kind: "function" },
    { name: "refund", file: "src/pay.ts", kind: "function" },
    { name: "unused", file: "src/util.ts", kind: "function" },
    { name: "unused", file: "src/other.ts", kind: "function" },
  ],
  downstream: [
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
      callers: [{ name: "refundRoute", file: "src/api/refund.ts", line: 8 }],
      endpoints_affected: ["POST /checkout", "POST /refund"],
      crons_affected: ["retry-payments"],
    },
  ],
  summary: "4 changed symbols, 3 callers, 2 endpoints, 1 cron affected.",
};

describe("blastStats", () => {
  it("counts symbols, total callers and unique endpoints / crons", () => {
    expect(blastStats(blast)).toEqual({ symbols: 4, callers: 3, endpoints: 2, crons: 1 });
  });

  it("is all zeros for an empty response", () => {
    expect(blastStats({ changed_symbols: [], downstream: [], summary: "" })).toEqual({
      symbols: 0,
      callers: 0,
      endpoints: 0,
      crons: 0,
    });
  });
});

describe("symbolsWithoutCallers", () => {
  it("lists changed symbols no group covers, once per name", () => {
    expect(symbolsWithoutCallers(blast)).toEqual(["unused"]);
  });

  it("treats a group with no callers as uncovered", () => {
    expect(
      symbolsWithoutCallers({
        ...blast,
        downstream: [{ symbol: "charge", callers: [], endpoints_affected: [], crons_affected: [] }],
      }),
    ).toEqual(["charge", "refund", "unused"]);
  });
});
