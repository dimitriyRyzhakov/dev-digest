import type { Agent, AgentEstimate } from "@devdigest/shared";

/** Agents per multi-run. Mirrors MAX_MULTI_AGENTS in contracts/observability
 *  (that file cannot be imported at runtime by Next, see client/INSIGHTS). */
export const MAX_AGENTS = 5;

/** Preselection of both pickers: the first enabled agents in list order. */
export function defaultAgentIds(agents: readonly Pick<Agent, "id" | "enabled">[]): string[] {
  return agents
    .filter((a) => a.enabled)
    .slice(0, MAX_AGENTS)
    .map((a) => a.id);
}

/** Check / uncheck one agent; checking one more than MAX_AGENTS changes nothing. */
export function toggleAgentId(ids: readonly string[], id: string): string[] {
  if (ids.includes(id)) return ids.filter((x) => x !== id);
  return ids.length >= MAX_AGENTS ? [...ids] : [...ids, id];
}

export interface EstimateTotals {
  /** Slowest selected agent (they run in parallel); null when nothing is known. */
  durationMs: number | null;
  /** Sum of the known costs; null when nothing is known. */
  costUsd: number | null;
  /** True when at least one selected agent has no value for that total. */
  durationPartial: boolean;
  costPartial: boolean;
}

export function estimateTotals(ids: readonly string[], estimates: readonly AgentEstimate[]): EstimateTotals {
  const selected = ids.map((id) => estimates.find((e) => e.agent_id === id));
  const durations = selected.map((e) => e?.avg_duration_ms).filter((v) => v != null);
  const costs = selected.map((e) => e?.avg_cost_usd).filter((v) => v != null);
  return {
    durationMs: durations.length > 0 ? Math.max(...durations) : null,
    costUsd: costs.length > 0 ? costs.reduce((sum, c) => sum + c, 0) : null,
    durationPartial: durations.length < ids.length,
    costPartial: costs.length < ids.length,
  };
}
