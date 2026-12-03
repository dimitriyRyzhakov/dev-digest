import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import blast from "@messages/en/blast.json";
import type { DownstreamImpact } from "@/lib/types";
import { BlastGraph } from "./BlastGraph";

afterEach(cleanup);

function renderGraph(downstream: DownstreamImpact[]) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ blast }}>
      <BlastGraph downstream={downstream} />
    </NextIntlClientProvider>,
  );
}

describe("BlastGraph", () => {
  it("draws symbol, caller and endpoint / cron nodes with edges, full labels in <title> and a legend", () => {
    renderGraph([
      {
        symbol: "chargeCustomerWithAVeryLongName",
        callers: [{ name: "checkout", file: "src/api/handlers/checkout/index.ts", line: 12 }],
        endpoints_affected: ["POST /checkout"],
        crons_affected: ["retry-payments"],
      },
    ]);
    expect(screen.getByRole("img", { name: "Blast radius graph" })).toBeInTheDocument();
    expect(screen.getAllByTestId("blast-graph-node-symbol")).toHaveLength(1);
    expect(screen.getAllByTestId("blast-graph-node-caller")).toHaveLength(1);
    expect(screen.getAllByTestId("blast-graph-node-endpoint")).toHaveLength(1);
    expect(screen.getAllByTestId("blast-graph-node-cron")).toHaveLength(1);
    expect(screen.getAllByTestId("blast-graph-edge")).toHaveLength(3);
    // long labels are truncated in the node, full text stays in <title>
    expect(screen.getByText("chargeCustomerWithAVeryLongName()")).toBeInTheDocument();
    expect(
      screen.getByText("checkout — src/api/handlers/checkout/index.ts:12").tagName.toLowerCase(),
    ).toBe("title");
    // the caller node draws the function name at scale 1 (svg width = layout width)
    expect(screen.getByText("checkout").tagName.toLowerCase()).toBe("text");
    const svg = screen.getByRole("img", { name: "Blast radius graph" });
    expect(Number(svg.getAttribute("width"))).toBeLessThanOrEqual(560);
    expect(screen.getByText("Changed symbol")).toBeInTheDocument();
    expect(screen.getByText("Cron / job")).toBeInTheDocument();
  });

  it("shows the empty message when there are no edges", () => {
    renderGraph([]);
    expect(screen.getByText("No downstream callers to graph.")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });
});
