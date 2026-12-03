/* BlastGraph helpers — pure (L1) layout of the blast radius as three columns:
   changed symbols → callers → endpoints / crons. The contract ties endpoints and
   crons to a symbol (via its callers' files), not to one caller, so those edges
   start at the symbol and are drawn dashed. */
import type { DownstreamImpact } from "@/lib/types";

export type GraphNodeKind = "symbol" | "caller" | "endpoint" | "cron";

export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  /** Full text (shown in `<title>`). */
  full: string;
  /** Possibly truncated text drawn in the node. */
  label: string;
  x: number;
  y: number;
}

export interface GraphEdge {
  id: string;
  path: string;
  /** symbol → endpoint / cron edges skip the caller column. */
  indirect: boolean;
}

export interface GraphLayout {
  nodes: GraphNode[];
  edges: GraphEdge[];
  width: number;
  height: number;
}

export interface GraphSizes {
  nodeWidth: number;
  nodeHeight: number;
  rowGap: number;
  columnGap: number;
  padding: number;
  maxLabel: number;
}

/** Cut to `max` chars with an ellipsis; paths keep their tail (`…/file.ts:12`), names their head. */
export function truncateLabel(text: string, max: number, keepTail = false): string {
  if (text.length <= max) return text;
  if (max <= 1) return "…";
  return keepTail ? `…${text.slice(text.length - (max - 1))}` : `${text.slice(0, max - 1)}…`;
}

/** Cubic curve from the right edge of one node to the left edge of another. */
function curve(x1: number, y1: number, x2: number, y2: number): string {
  const mx = (x1 + x2) / 2;
  return `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;
}

interface Pending {
  id: string;
  kind: GraphNodeKind;
  full: string;
  /** Text drawn in the node before truncation (defaults to `full`). */
  text?: string;
}

/** Nodes (unique per column) and edges for the given downstream groups, in server order. */
export function layoutGraph(downstream: DownstreamImpact[], sz: GraphSizes): GraphLayout {
  const cols: Pending[][] = [[], [], []];
  const seen = new Set<string>();
  const links: Array<{ from: string; to: string; indirect: boolean }> = [];
  const linked = new Set<string>();
  const link = (from: string, to: string, indirect: boolean) => {
    const key = `${from}->${to}`;
    if (!linked.has(key)) {
      linked.add(key);
      links.push({ from, to, indirect });
    }
  };
  const add = (col: number, node: Pending) => {
    if (!seen.has(node.id)) {
      seen.add(node.id);
      cols[col]!.push(node);
    }
  };

  downstream.forEach((d, gi) => {
    if (d.callers.length === 0) return;
    const symId = `s:${gi}:${d.symbol}`;
    add(0, { id: symId, kind: "symbol", full: `${d.symbol}()` });
    for (const c of d.callers) {
      const id = `c:${c.file}:${c.line}`;
      // node shows the caller (function) name; `<title>` adds its full `file:line`
      add(1, { id, kind: "caller", text: c.name, full: `${c.name} — ${c.file}:${c.line}` });
      link(symId, id, false);
    }
    for (const e of d.endpoints_affected) {
      const id = `e:${e}`;
      add(2, { id, kind: "endpoint", full: e });
      link(symId, id, true);
    }
    for (const k of d.crons_affected) {
      const id = `k:${k}`;
      add(2, { id, kind: "cron", full: k });
      link(symId, id, true);
    }
  });

  const rowH = sz.nodeHeight + sz.rowGap;
  const maxRows = Math.max(...cols.map((c) => c.length));
  const height = maxRows === 0 ? 0 : sz.padding * 2 + maxRows * rowH - sz.rowGap;
  const width = sz.padding * 2 + sz.nodeWidth * 3 + sz.columnGap * 2;

  const nodes: GraphNode[] = [];
  const pos = new Map<string, GraphNode>();
  cols.forEach((col, ci) => {
    const offset = ((maxRows - col.length) * rowH) / 2;
    col.forEach((n, ri) => {
      const { text, ...rest } = n;
      const node: GraphNode = {
        ...rest,
        label: truncateLabel(text ?? n.full, sz.maxLabel),
        x: sz.padding + ci * (sz.nodeWidth + sz.columnGap),
        y: sz.padding + offset + ri * rowH,
      };
      nodes.push(node);
      pos.set(n.id, node);
    });
  });

  const edges: GraphEdge[] = links.map((l) => {
    const a = pos.get(l.from)!;
    const b = pos.get(l.to)!;
    const mid = sz.nodeHeight / 2;
    return {
      id: `${l.from}->${l.to}`,
      path: curve(a.x + sz.nodeWidth, a.y + mid, b.x, b.y + mid),
      indirect: l.indirect,
    };
  });

  return { nodes, edges, width, height };
}
