import { describe, expect, it } from "vitest";
import { splitInlineCode } from "./helpers";

describe("splitInlineCode", () => {
  it("splits backtick spans into code parts", () => {
    expect(splitInlineCode("calls `now()` on `src/app.ts` boot")).toEqual([
      { code: false, text: "calls " },
      { code: true, text: "now()" },
      { code: false, text: " on " },
      { code: true, text: "src/app.ts" },
      { code: false, text: " boot" },
    ]);
  });

  it("keeps plain text, unmatched and empty backticks literal", () => {
    expect(splitInlineCode("no code here")).toEqual([{ code: false, text: "no code here" }]);
    expect(splitInlineCode("a ` b")).toEqual([{ code: false, text: "a ` b" }]);
    expect(splitInlineCode("x `` y")).toEqual([{ code: false, text: "x `` y" }]);
    expect(splitInlineCode("")).toEqual([]);
  });
});
