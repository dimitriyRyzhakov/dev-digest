import type { AgentColumn, MultiAgentRun, MultiAgentRunSummary } from "@devdigest/shared";
import { NO_DATA, formatUsd } from "@/lib/format-cost";
import { formatSeconds } from "@/lib/format-duration";

const AGENT_COLORS = ["var(--accent)", "var(--warn)", "var(--ok)", "var(--crit)", "var(--info)"];

/** Automatic agent colour by position in the list. Decoration only: the name is always shown. */
export function agentColor(index: number): string {
  return AGENT_COLORS[index % AGENT_COLORS.length]!;
}

/** Light background tint of an agent colour. */
export function agentTint(color: string): string {
  return `color-mix(in srgb, ${color} 12%, var(--bg-elevated))`;
}

export const STATUS_COLOR: Record<AgentColumn["status"], string> = {
  running: "var(--warn)",
  done: "var(--ok)",
  failed: "var(--crit)",
  cancelled: "var(--text-muted)",
};

export const HISTORY_COLOR: Record<MultiAgentRunSummary["status"], string> = {
  running: "var(--warn)",
  done: "var(--ok)",
  incomplete: "var(--crit)",
};

/** "8.2s · $0.060"; unknown values are an em dash, never 0. */
export function columnMeta(column: Pick<AgentColumn, "duration_ms" | "cost_usd">): string {
  const duration = column.duration_ms == null ? NO_DATA : formatSeconds(column.duration_ms);
  return `${duration} · ${formatUsd(column.cost_usd)}`;
}

/** What the header totals can claim: is any duration known, and is some agent's cost missing from the sum. */
export function runTotals(run: Pick<MultiAgentRun, "columns" | "total_cost_usd">): {
  durationKnown: boolean;
  costPartial: boolean;
} {
  return {
    durationKnown: run.columns.some((c) => c.duration_ms != null),
    costPartial: run.total_cost_usd != null && run.columns.some((c) => c.cost_usd == null),
  };
}
