/* Pure helpers for ArchitectureBody: style the model's validated flowchart. The
   server lets the model use only `:::entry|layer|external` classes and never
   `classDef`; the client appends its own classDefs here. */

import type { TourNodeKind } from "@devdigest/shared";
import { DEFAULT_NODE_STYLE, NODE_RADIUS, NODE_STYLE } from "./constants";

/** One Mermaid `classDef` line per node kind (rounded corners via `rx`/`ry`). */
export function classDefLines(): string[] {
  const line = (name: string, n: { fill: string; stroke: string; width: number; dash: string | null; text: string }) => {
    const dash = n.dash ? `,stroke-dasharray:${n.dash}` : "";
    return `  classDef ${name} fill:${n.fill},stroke:${n.stroke},stroke-width:${n.width}px${dash},rx:${NODE_RADIUS}px,ry:${NODE_RADIUS}px,color:${n.text}`;
  };
  return [
    // Nodes without a kind: same shape, neutral border.
    line("default", DEFAULT_NODE_STYLE),
    ...(Object.keys(NODE_STYLE) as TourNodeKind[]).map((kind) => line(kind, NODE_STYLE[kind])),
  ];
}

/** A Mermaid `%%{…}%%` directive opener anywhere (Mermaid does not anchor it). */
const DIRECTIVE_RE = /%%\s*\{/;

/** True when the chart carries a Mermaid directive (config / themeCSS injection). */
export function hasMermaidDirective(mermaid: string): boolean {
  return DIRECTIVE_RE.test(mermaid);
}

/**
 * An edge label right after an arrow: `-->|reads|`. The server's validator
 * allows labels only in this form and forbids `|` inside node labels, so a
 * `|…|` after an arrow is always an edge label.
 */
const EDGE_LABEL_RE = /(-->|---|-\.->|==>|-\.-|===)[ \t]*\|[^|\n]*\|/g;

/**
 * The chart without edge labels (design: unlabelled arrows; labels also turn
 * into extra layout ranks and widen the chart). Only removes characters —
 * nodes, classes and arrows stay; the stored chart is unchanged.
 */
export function stripEdgeLabels(mermaid: string): string {
  return mermaid.replace(EDGE_LABEL_RE, "$1");
}

/**
 * The validated flowchart without edge labels and with the per-kind classDefs
 * appended, or null when it carries a directive (defence in depth; the server
 * already rejects these). The directive check runs on the chart as received.
 */
export function withNodeStyles(mermaid: string): string | null {
  if (hasMermaidDirective(mermaid)) return null;
  return [stripEdgeLabels(mermaid).trimEnd(), ...classDefLines()].join("\n");
}
