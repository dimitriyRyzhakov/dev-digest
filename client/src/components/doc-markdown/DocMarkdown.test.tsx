import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import contextMessages from "@messages/en/context.json";
import { DocMarkdown } from "./DocMarkdown";

afterEach(cleanup);

function renderDoc(text: string) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ context: contextMessages }}>
      <DocMarkdown>{text}</DocMarkdown>
    </NextIntlClientProvider>,
  );
}

describe("DocMarkdown codeTone", () => {
  it("keeps the grey inline-code chip by default and uses the accent chip when opted in", () => {
    renderDoc("Run `pnpm dev`.");
    expect(screen.getByText("pnpm dev").style.background).toBe("var(--bg-hover)");
    cleanup();
    render(
      <NextIntlClientProvider locale="en" messages={{ context: contextMessages }}>
        <DocMarkdown codeTone="accent">{"Run `pnpm dev`."}</DocMarkdown>
      </NextIntlClientProvider>,
    );
    const code = screen.getByText("pnpm dev");
    expect(code.style.background).toBe("var(--accent-bg)");
    expect(code.style.color).toBe("var(--accent)");
  });
});

describe("DocMarkdown (untrusted repo docs)", () => {
  it("shows raw HTML as text, loads no image and filters link schemes", () => {
    const doc = [
      "# Rules",
      "",
      '<script>alert("x")</script>',
      "",
      '<img src="https://tracker.example/p.gif">',
      "",
      "![logo](https://cdn.example/logo.png) and ![local](./a.png)",
      "",
      "[docs](https://example.com/docs) · [bad](javascript:alert(1)) · [rel](./other.md)",
    ].join("\n");
    const { container } = renderDoc(doc);

    // Raw HTML is escaped text, never an element.
    // (react-markdown 9 turns block HTML into a bare text node, so match on textContent.)
    expect(container.textContent).toContain('<script>alert("x")</script>');
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).toContain('<img src="https://tracker.example/p.gif">');
    // No <img> at all, so nothing is fetched on render.
    expect(container.querySelector("img")).toBeNull();

    // An http(s) image is a text link; a relative one is plain text.
    const imageLink = screen.getByRole("link", { name: /\[image: logo\]/ });
    expect(imageLink).toHaveAttribute("href", "https://cdn.example/logo.png");
    expect(imageLink).toHaveAttribute("rel", "noopener noreferrer nofollow");
    expect(screen.getByText("[image: local]").tagName).toBe("SPAN");

    expect(screen.getByRole("link", { name: "docs" })).toHaveAttribute("href", "https://example.com/docs");
    expect(screen.getByText("bad").closest("a")).not.toHaveAttribute("href");
    expect(screen.getByRole("link", { name: "rel" })).toHaveAttribute("href", "./other.md");
  });

  it("neutralises adversarial vectors: obfuscated schemes, data/reference images, raw anchors and iframes (AC-36, AC-37)", () => {
    const doc = [
      "[tab](java&#x09;script:alert(1)) [ent](&#106;avascript:alert(2)) [vb](vbscript:x) [data](data:text/html,<b>x)",
      "",
      "![d](data:image/svg+xml;base64,AAAA) ![proto](//evil.example/p.png) ![ref][r]",
      "",
      '<a href="javascript:alert(3)">raw anchor</a>',
      "",
      '<iframe src="https://evil.example"></iframe>',
      "",
      "[r]: https://tracker.example/ref.gif",
    ].join("\n");
    const { container } = renderDoc(doc);

    // Nothing that can load or execute becomes an element.
    expect(container.querySelector("img, iframe, script, object, embed, svg")).toBeNull();
    // Raw HTML stays visible as text.
    expect(container.textContent).toContain('<iframe src="https://evil.example"></iframe>');
    expect(container.textContent).toContain('<a href="javascript:alert(3)">raw anchor</a>');
    // No live anchor carries an executable or data scheme.
    for (const a of Array.from(container.querySelectorAll("a"))) {
      expect(a.getAttribute("href") ?? "").not.toMatch(/^\s*(javascript|vbscript|data):/i);
    }
    // A protocol-relative image is not an http(s) URL → plain text, not a link.
    expect(screen.getByText("[image: proto]").tagName).toBe("SPAN");
    expect(screen.getByText("[image: d]").tagName).toBe("SPAN");
  });
});
