/* ArchitectureBody — the Architecture overview card body: model prose as
   escaped Markdown (AC-34), the validated flowchart with a legend and a
   screen-reader text alternative (AC-35); a diagram the browser cannot render
   is hidden with its legend and the prose stays (AC-36). Only a section
   without prose (skeleton, AC-27) shows the detected stack and top-level
   folders; a model tour shows prose + diagram as in the design. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { TourArchitecture } from "@devdigest/shared";
import { DocMarkdown } from "@/components/doc-markdown";
import { MermaidDiagram } from "@/components/mermaid-diagram";
import { DIAGRAM_LOOK, DIAGRAM_MIN_SCALE, NODE_KINDS, NODE_STYLE } from "./constants";
import { withNodeStyles } from "./helpers";
import { s } from "./styles";

export function ArchitectureBody({ arch }: { arch: TourArchitecture }) {
  const t = useTranslations("onboarding.architecture");
  const chart = arch.diagram ? withNodeStyles(arch.diagram.mermaid) : null;
  // The chart that failed to render; a new chart gets a fresh chance.
  const [failedChart, setFailedChart] = React.useState<string | null>(null);
  const showFacts = !arch.prose;

  return (
    <div style={s.root}>
      {arch.prose && <DocMarkdown codeTone="accent">{arch.prose}</DocMarkdown>}
      {chart != null && failedChart !== chart && arch.diagram && (
        <figure style={s.figure}>
          <div aria-hidden>
            <MermaidDiagram
              chart={chart}
              naturalSize
              minScale={DIAGRAM_MIN_SCALE}
              look={DIAGRAM_LOOK}
              frameStyle={s.panel}
              onInvalid={() => setFailedChart(chart)}
            />
          </div>
          <ul style={s.legend} aria-label={t("legendLabel")}>
            {NODE_KINDS.map((kind) => (
              <li key={kind} style={s.legendItem}>
                <span style={s.swatch(NODE_STYLE[kind])} aria-hidden />
                {t(`legend.${kind}`)}
              </li>
            ))}
          </ul>
          <figcaption style={s.srOnly}>{t("textAlternative", { text: arch.diagram.text_alternative })}</figcaption>
        </figure>
      )}
      {showFacts && arch.stack.length > 0 && (
        <div style={s.row}>
          <span style={s.label}>{t("stack")}</span>
          {arch.stack.map((item) => (
            <Badge key={item}>{item}</Badge>
          ))}
        </div>
      )}
      {showFacts && arch.top_level.length > 0 && (
        <div style={s.row}>
          <span style={s.label}>{t("topLevel")}</span>
          {arch.top_level.map((dir) => (
            <Badge key={dir} mono>
              {dir}
            </Badge>
          ))}
        </div>
      )}
    </div>
  );
}

export default ArchitectureBody;
