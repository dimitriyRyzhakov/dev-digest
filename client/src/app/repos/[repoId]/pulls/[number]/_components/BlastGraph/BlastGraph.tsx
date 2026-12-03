/* BlastGraph — pure SVG (no chart dependency) of the blast radius in three
   columns: changed symbol → callers → endpoints / crons, with curved edges,
   truncated labels (full text in `<title>`) and a legend. Labels are repo
   content rendered as SVG text nodes only. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { DownstreamImpact } from "@/lib/types";
import { GRAPH, LEGEND_KINDS, NODE_TONE } from "./constants";
import { layoutGraph, type GraphNode } from "./helpers";
import { s } from "./styles";

export function BlastGraph({ downstream }: { downstream: DownstreamImpact[] }) {
  const t = useTranslations("blast");
  const layout = layoutGraph(downstream, GRAPH);

  if (layout.edges.length === 0) return <p style={s.empty}>{t("graph.empty")}</p>;

  return (
    <div style={s.wrap}>
      <div style={s.scroller}>
        <svg
          role="img"
          aria-label={t("graph.ariaLabel")}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          width={layout.width}
          height={layout.height}
          style={s.svg}
        >
          {layout.edges.map((e) => (
            <path
              key={e.id}
              d={e.path}
              fill="none"
              stroke="var(--border-strong)"
              strokeWidth={1.2}
              strokeDasharray={e.indirect ? "4 3" : undefined}
              data-testid="blast-graph-edge"
            />
          ))}
          {layout.nodes.map((n) => (
            <GraphNodeBox key={n.id} node={n} />
          ))}
        </svg>
      </div>
      <ul style={s.legend}>
        {LEGEND_KINDS.map((kind) => (
          <li key={kind} style={s.legendItem}>
            <span style={s.swatch(NODE_TONE[kind].bg, NODE_TONE[kind].stroke)} />
            {t(`legend.${kind}`)}
          </li>
        ))}
      </ul>
    </div>
  );
}

function GraphNodeBox({ node }: { node: GraphNode }) {
  const tone = NODE_TONE[node.kind];
  return (
    <g data-testid={`blast-graph-node-${node.kind}`}>
      <title>{node.full}</title>
      <rect
        x={node.x}
        y={node.y}
        width={GRAPH.nodeWidth}
        height={GRAPH.nodeHeight}
        rx={6}
        fill={tone.bg}
        stroke={tone.stroke}
      />
      <text
        x={node.x + 8}
        y={node.y + GRAPH.nodeHeight / 2}
        dominantBaseline="central"
        fill={tone.c}
        style={s.label}
      >
        {node.label}
      </text>
    </g>
  );
}
