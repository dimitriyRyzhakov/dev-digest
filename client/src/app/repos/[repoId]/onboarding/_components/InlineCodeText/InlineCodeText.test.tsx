import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { InlineCodeText } from "./InlineCodeText";

describe("InlineCodeText", () => {
  it("renders backtick spans as <code> without the backticks", () => {
    const { container } = render(<InlineCodeText text="calls `now()` once" />);
    const codes = container.querySelectorAll("code");
    expect(codes).toHaveLength(1);
    expect(codes[0]!.textContent).toBe("now()");
    expect(container.textContent).toBe("calls now() once");
  });

  it("escapes HTML and does not render Markdown links", () => {
    const { container } = render(
      <InlineCodeText text={'<img src=x onerror="alert(1)"> [x](javascript:alert(1)) `<b>bold</b>`'} />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("a")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
    expect(container.querySelector("code")!.textContent).toBe("<b>bold</b>");
  });
});
