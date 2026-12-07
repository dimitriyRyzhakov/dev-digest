import { describe, it, expect } from "vitest";
import type { FindingRecord, ReviewRecord } from "@devdigest/shared";
import {
  collectFindings,
  diffFocus,
  openFilePatch,
  reviewForRun,
  tabPatch,
  withSearchParam,
  withSearchParams,
} from "./helpers";

const finding = (id: string) => ({ id }) as FindingRecord;
const review = (run_id: string, ids: string[]) =>
  ({ id: `rev-${run_id}`, run_id, findings: ids.map(finding) }) as unknown as ReviewRecord;

describe("PrDetailView helpers", () => {
  it("collectFindings flattens findings of every run in order", () => {
    const runs = [review("r1", ["a", "b"]), review("r2", []), review("r3", ["c"])];
    expect(collectFindings(runs).map((f) => f.id)).toEqual(["a", "b", "c"]);
  });

  it("reviewForRun finds the review of a run, undefined for null/unknown", () => {
    const runs = [review("r1", []), review("r2", [])];
    expect(reviewForRun(runs, "r2")?.id).toBe("rev-r2");
    expect(reviewForRun(runs, null)).toBeUndefined();
    expect(reviewForRun(runs, "nope")).toBeUndefined();
  });

  it("withSearchParam sets, replaces and removes one param", () => {
    expect(withSearchParam("", "tab", "findings")).toBe("?tab=findings");
    expect(withSearchParam("tab=overview&trace=r1", "tab", "diff")).toBe("?tab=diff&trace=r1");
    expect(withSearchParam("tab=diff&trace=r1", "trace", null)).toBe("?tab=diff");
    expect(withSearchParam("trace=r1", "trace", null)).toBe("");
  });

  it("openFilePatch deep-links Files changed (path URL-encoded); tabPatch clears the focus", () => {
    expect(withSearchParams("tab=overview&trace=r1", openFilePatch("src/a b.ts", 12))).toBe(
      "?tab=diff&trace=r1&file=src%2Fa+b.ts&line=12",
    );
    expect(withSearchParams("tab=overview", openFilePatch("src/a.ts", null))).toBe("?tab=diff&file=src%2Fa.ts");
    expect(withSearchParams("tab=diff&file=src%2Fa.ts&line=12", tabPatch("overview"))).toBe("?tab=overview");
  });

  it("diffFocus reads file/line only on the diff tab and drops a bad line", () => {
    expect(diffFocus("diff", "src/a.ts", "12")).toEqual({ file: "src/a.ts", line: 12 });
    expect(diffFocus("diff", "src/a.ts", null)).toEqual({ file: "src/a.ts", line: null });
    expect(diffFocus("diff", "src/a.ts", "-3")).toEqual({ file: "src/a.ts", line: null });
    expect(diffFocus("diff", "src/a.ts", "0")).toEqual({ file: "src/a.ts", line: null });
    expect(diffFocus("diff", "src/a.ts", "12abc")).toEqual({ file: "src/a.ts", line: null });
    expect(diffFocus("overview", "src/a.ts", "12")).toBeNull();
    expect(diffFocus("diff", null, "12")).toBeNull();
  });
});
