"use client";

import React from "react";
import { fitScale, mermaidConfig, type MermaidLook } from "./helpers";

let seq = 0;

/** Mermaid diagrams must start with a known graph keyword. Anything else
 *  (prose, JSON like {"type":"Buffer"...}, empty) is not a diagram → skip. */
const MERMAID_RE =
  /^\s*(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram(-v2)?|erDiagram|journey|gantt|pie|mindmap|timeline|gitGraph|quadrantChart|requirementDiagram|C4Context)\b/;

function looksLikeMermaid(src: string): boolean {
  return MERMAID_RE.test(src.trim());
}

const FRAME: React.CSSProperties = {
  justifyContent: "center",
  textAlign: "center",
  background: "var(--bg-elevated)",
  border: "1px solid var(--border)",
  borderRadius: 8,
  padding: 12,
  overflowX: "auto",
};

/** Natural (viewBox) size of a rendered SVG, read from its width/height attrs. */
function naturalSizeOf(svg: SVGSVGElement): { w: number; h: number } {
  return { w: Number(svg.getAttribute("width")) || 0, h: Number(svg.getAttribute("height")) || 0 };
}

/**
 * Renders a mermaid diagram string to inline SVG. mermaid is imported lazily
 * (client-only). We VALIDATE with mermaid.parse({suppressErrors}) before
 * rendering — mermaid otherwise injects a "Syntax error" bomb graphic into the
 * DOM on bad input instead of throwing. Junk/unparseable input renders nothing.
 *
 * `naturalSize` (opt-in): render the SVG at scale 1 (mermaid `useMaxWidth:
 * false`, width = viewBox) inside a horizontally scrollable frame instead of
 * shrinking a wide diagram to the card, so labels stay readable on narrow
 * panes. Default (off) keeps the fit-to-width behaviour.
 * `minScale` (with `naturalSize`): shrink a wider diagram to fit the frame,
 * never below this scale; below it the frame scrolls.
 * `look` / `frameStyle`: fixed per-consumer mermaid config and frame overrides
 * (from client code, never from the diagram text).
 */
export function MermaidDiagram({
  chart,
  onInvalid,
  naturalSize = false,
  minScale,
  look,
  frameStyle,
}: {
  chart: string;
  onInvalid?: () => void;
  naturalSize?: boolean;
  minScale?: number;
  look?: MermaidLook;
  frameStyle?: React.CSSProperties;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [state, setState] = React.useState<"pending" | "ok" | "invalid">("pending");
  // Latest callback / look without re-running the render effect when only
  // their identity changes (the look is a fixed object per consumer).
  const onInvalidRef = React.useRef(onInvalid);
  const lookRef = React.useRef(look);
  React.useEffect(() => {
    onInvalidRef.current = onInvalid;
    lookRef.current = look;
  });

  React.useEffect(() => {
    if (state === "invalid") onInvalidRef.current?.();
  }, [state]);

  React.useEffect(() => {
    let cancelled = false;
    const src = (chart ?? "").trim();
    if (!looksLikeMermaid(src)) {
      setState("invalid");
      return;
    }
    setState("pending");
    (async () => {
      try {
        const mermaid = (await import("mermaid")).default;
        // mermaid config is global and initialize() starts from the defaults:
        // pass the full config on every render so an opt-in natural size or
        // look never leaks into other consumers.
        mermaid.initialize(mermaidConfig(!naturalSize, lookRef.current));
        // parse first; suppressErrors → returns false (no throw, no DOM bomb).
        const valid = await mermaid.parse(src, { suppressErrors: true });
        if (cancelled) return;
        if (!valid) {
          setState("invalid");
          return;
        }
        const { svg } = await mermaid.render(`dd-mermaid-${seq++}`, src);
        if (cancelled) return;
        if (ref.current) ref.current.innerHTML = svg;
        setState("ok");
      } catch {
        if (!cancelled) setState("invalid");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [chart, naturalSize]);

  // Fit to the frame with a floor: keeps the SVG size in sync with the frame
  // width (layout is the external system), re-measured on every resize.
  React.useEffect(() => {
    const frame = ref.current;
    if (state !== "ok" || !naturalSize || minScale == null || !frame) return;
    const svg = frame.querySelector("svg");
    if (!svg) return;
    const natural = naturalSizeOf(svg);
    if (!natural.w || !natural.h) return;
    const apply = () => {
      const cs = getComputedStyle(frame);
      const available = frame.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
      const scale = fitScale(available, natural.w, minScale);
      svg.setAttribute("width", String(Math.round(natural.w * scale)));
      svg.setAttribute("height", String(Math.round(natural.h * scale)));
    };
    apply();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(apply);
    ro.observe(frame);
    return () => ro.disconnect();
  }, [state, naturalSize, minScale, chart]);

  // Not a (valid) diagram → render nothing rather than a broken box.
  if (state === "invalid") return null;

  return (
    <div
      ref={ref}
      data-natural-size={naturalSize || undefined}
      style={{
        ...FRAME,
        ...frameStyle,
        // natural size: block + centred inline SVG, so a diagram wider than the
        // frame starts at the left edge and scrolls (a centred flex row would
        // push its left part out of the scroll range).
        display: state === "ok" ? (naturalSize ? "block" : "flex") : "none",
      }}
    />
  );
}

export default MermaidDiagram;
