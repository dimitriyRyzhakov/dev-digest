import { describe, it, expect, afterEach, vi } from "vitest";
import { render, cleanup, waitFor } from "@testing-library/react";

const m = vi.hoisted(() => ({
  initialize: vi.fn(),
  parse: vi.fn(),
  render: vi.fn(),
}));

vi.mock("mermaid", () => ({
  default: { initialize: m.initialize, parse: m.parse, render: m.render },
}));

import { MermaidDiagram } from "./MermaidDiagram";

afterEach(() => {
  cleanup();
  m.initialize.mockReset();
  m.parse.mockReset();
  m.render.mockReset();
});

describe("MermaidDiagram naturalSize (U5)", () => {
  const chart = "flowchart LR\n a --> b";

  it("keeps fit-to-width by default (useMaxWidth true, centred flex frame)", async () => {
    m.parse.mockResolvedValue(true);
    m.render.mockResolvedValue({ svg: "<svg></svg>" });
    const { container } = render(<MermaidDiagram chart={chart} />);
    await waitFor(() => expect(container.querySelector("svg")).not.toBeNull());
    expect(m.initialize).toHaveBeenCalledWith(expect.objectContaining({ flowchart: { useMaxWidth: true } }));
    const frame = container.firstElementChild as HTMLElement;
    expect(frame.style.display).toBe("flex");
    expect(frame.hasAttribute("data-natural-size")).toBe(false);
  });

  it("renders at scale 1 in a scrollable block frame when opted in", async () => {
    m.parse.mockResolvedValue(true);
    m.render.mockResolvedValue({ svg: "<svg></svg>" });
    const { container } = render(<MermaidDiagram chart={chart} naturalSize />);
    await waitFor(() => expect(container.querySelector("svg")).not.toBeNull());
    expect(m.initialize).toHaveBeenCalledWith(expect.objectContaining({ flowchart: { useMaxWidth: false } }));
    const frame = container.firstElementChild as HTMLElement;
    expect(frame.style.display).toBe("block");
    expect(frame.style.overflowX).toBe("auto");
    expect(frame.getAttribute("data-natural-size")).toBe("true");
  });
});

describe("MermaidDiagram look + fit (U6.1)", () => {
  const chart = "flowchart LR\n a --> b";

  it("passes the look to mermaid, applies the frame style and shrinks to the frame down to minScale", async () => {
    m.parse.mockResolvedValue(true);
    m.render.mockResolvedValue({ svg: '<svg width="1000" height="200"></svg>' });
    const widths = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(840);
    try {
      const { container } = render(
        <MermaidDiagram
          chart={chart}
          naturalSize
          minScale={0.7}
          look={{ curve: "step", fontSize: 13 }}
          frameStyle={{ padding: "0 20px", borderRadius: 12 }}
        />,
      );
      await waitFor(() => expect(container.querySelector("svg")?.getAttribute("width")).toBe("800"));
      expect(container.querySelector("svg")?.getAttribute("height")).toBe("160");
      expect(m.initialize).toHaveBeenCalledWith(
        expect.objectContaining({
          securityLevel: "strict",
          flowchart: { useMaxWidth: false, curve: "step" },
          themeVariables: { fontSize: "13px" },
        }),
      );
      const frame = container.firstElementChild as HTMLElement;
      expect(frame.style.borderRadius).toBe("12px");
    } finally {
      widths.mockRestore();
    }
  });

  it("keeps the floor scale on a narrow frame (scrolls instead of shrinking further)", async () => {
    m.parse.mockResolvedValue(true);
    m.render.mockResolvedValue({ svg: '<svg width="1000" height="200"></svg>' });
    const widths = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(300);
    try {
      const { container } = render(<MermaidDiagram chart={chart} naturalSize minScale={0.7} />);
      await waitFor(() => expect(container.querySelector("svg")?.getAttribute("width")).toBe("700"));
    } finally {
      widths.mockRestore();
    }
  });
});

describe("MermaidDiagram onInvalid (AC-36)", () => {
  it("calls onInvalid and renders nothing for text that is not a diagram", async () => {
    const onInvalid = vi.fn();
    const { container } = render(<MermaidDiagram chart="just some prose" onInvalid={onInvalid} />);
    await waitFor(() => expect(onInvalid).toHaveBeenCalledTimes(1));
    expect(container).toBeEmptyDOMElement();
    expect(m.parse).not.toHaveBeenCalled();
  });

  it("calls onInvalid when mermaid rejects the syntax", async () => {
    m.parse.mockResolvedValue(false);
    const onInvalid = vi.fn();
    render(<MermaidDiagram chart={"flowchart LR\n a --> b"} onInvalid={onInvalid} />);
    await waitFor(() => expect(onInvalid).toHaveBeenCalledTimes(1));
    expect(m.render).not.toHaveBeenCalled();
  });

  it("does not call onInvalid for a diagram that renders", async () => {
    m.parse.mockResolvedValue(true);
    m.render.mockResolvedValue({ svg: "<svg data-ok='1'></svg>" });
    const onInvalid = vi.fn();
    const { container } = render(<MermaidDiagram chart={"flowchart LR\n a --> b"} onInvalid={onInvalid} />);
    await waitFor(() => expect(container.querySelector("svg")).not.toBeNull());
    expect(onInvalid).not.toHaveBeenCalled();
  });
});
