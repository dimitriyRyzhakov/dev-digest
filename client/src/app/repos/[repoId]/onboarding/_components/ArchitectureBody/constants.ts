import type { TourNodeKind } from "@devdigest/shared";
import type { MermaidLook } from "@/components/mermaid-diagram";

/** Node look per kind (design 03): transparent fill on the dark panel, rounded
    corners, a thin coloured border, white monospace label. The kind is also
    named in the legend and the text alternative (NFR-6). Hex values because
    Mermaid classDefs cannot read CSS variables. */
export const NODE_STYLE: Record<
  TourNodeKind,
  { fill: string; stroke: string; width: number; dash: string | null; text: string }
> = {
  entry: { fill: "transparent", stroke: "#d29922", width: 2, dash: null, text: "#e6edf3" },
  layer: { fill: "transparent", stroke: "#4c8dff", width: 1.5, dash: null, text: "#e6edf3" },
  external: { fill: "transparent", stroke: "#3fb950", width: 1.5, dash: null, text: "#e6edf3" },
};

/** Look of a node the model left without a kind class. */
export const DEFAULT_NODE_STYLE = { fill: "transparent", stroke: "#6a6a6a", width: 1.5, dash: null, text: "#e6edf3" };

/** Node corner radius, px (classDef `rx`/`ry`). */
export const NODE_RADIUS = 6;

export const NODE_KINDS: readonly TourNodeKind[] = ["entry", "layer", "external"];

/** Smallest scale the diagram may shrink to before the panel scrolls (U5: labels stay readable). */
export const DIAGRAM_MIN_SCALE = 0.8;

const MONO = '"JetBrains Mono", ui-monospace, "SF Mono", Menlo, monospace';
const PANEL_BG = "#0c0c0c"; // = --code-bg (dark)
const EDGE = "#6a6a6a"; // = --text-muted

/** Compact monospace look for the tour flowchart (fixed client config, never
    from the model). Edge labels are stripped before render (U6.8). */
export const DIAGRAM_LOOK: MermaidLook = {
  fontFamily: MONO,
  fontSize: 13,
  nodeSpacing: 26,
  rankSpacing: 36,
  padding: 10,
  diagramPadding: 8,
  curve: "step",
  htmlLabels: false,
  themeVariables: {
    background: PANEL_BG,
    mainBkg: PANEL_BG,
    nodeBorder: EDGE,
    nodeTextColor: "#e6edf3",
    textColor: "#e6edf3",
    lineColor: EDGE,
    arrowheadColor: EDGE,
    strokeWidth: "1",
  },
};
