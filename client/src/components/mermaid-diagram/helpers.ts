/* Pure helpers for MermaidDiagram: the mermaid config per render and the
   fit-to-frame scale. No React, no DOM. */

/** Edge curve names mermaid's flowchart renderer accepts. */
export type MermaidCurve = "basis" | "linear" | "step" | "stepBefore" | "stepAfter" | "monotoneX";

/**
 * Opt-in look for one diagram. Fixed values chosen by the calling component,
 * never by diagram text (diagram directives stay forbidden).
 */
export type MermaidLook = {
  fontFamily?: string;
  fontSize?: number;
  nodeSpacing?: number;
  rankSpacing?: number;
  /** Space between a node label and its border. */
  padding?: number;
  /** Space around the whole diagram inside the SVG. */
  diagramPadding?: number;
  curve?: MermaidCurve;
  htmlLabels?: boolean;
  themeVariables?: Record<string, string>;
  /** Extra CSS scoped by mermaid to this SVG (static, from client code only). */
  themeCSS?: string;
};

/**
 * The mermaid.initialize() config. mermaid's config is global and every
 * initialize() starts from its defaults, so each render passes its full look;
 * a plain diagram gets the defaults back.
 */
export function mermaidConfig(useMaxWidth: boolean, look?: MermaidLook): Record<string, unknown> {
  const l = look ?? {};
  const flowchart: Record<string, unknown> = { useMaxWidth };
  if (l.nodeSpacing != null) flowchart.nodeSpacing = l.nodeSpacing;
  if (l.rankSpacing != null) flowchart.rankSpacing = l.rankSpacing;
  if (l.padding != null) flowchart.padding = l.padding;
  if (l.diagramPadding != null) flowchart.diagramPadding = l.diagramPadding;
  if (l.curve) flowchart.curve = l.curve;
  if (l.htmlLabels != null) flowchart.htmlLabels = l.htmlLabels;

  const themeVariables: Record<string, string> = { ...l.themeVariables };
  if (l.fontFamily) themeVariables.fontFamily = l.fontFamily;
  if (l.fontSize != null) themeVariables.fontSize = `${l.fontSize}px`;

  return {
    startOnLoad: false,
    theme: "dark",
    securityLevel: "strict",
    ...(l.fontFamily ? { fontFamily: l.fontFamily } : {}),
    ...(l.htmlLabels != null ? { htmlLabels: l.htmlLabels } : {}),
    ...(Object.keys(themeVariables).length > 0 ? { themeVariables } : {}),
    ...(l.themeCSS ? { themeCSS: l.themeCSS } : {}),
    flowchart,
    sequence: { useMaxWidth },
    class: { useMaxWidth },
    state: { useMaxWidth },
    er: { useMaxWidth },
  };
}

/**
 * Scale (≤ 1) that fits a diagram of `natural` px into `available` px, never
 * below `floor`: below the floor the diagram keeps the floor and the frame
 * scrolls, so labels stay readable. Unknown sizes → 1.
 */
export function fitScale(available: number, natural: number, floor: number): number {
  if (!(available > 0) || !(natural > 0)) return 1;
  const fit = Math.min(1, available / natural);
  return Math.max(fit, Math.min(1, floor));
}
