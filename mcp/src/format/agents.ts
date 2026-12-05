import type { Agent } from '@devdigest/shared';
import { messages } from '../domain/errors.js';
import { MAX_CHARS, OMITTED_LINE_RESERVE, applyBudget } from './budget.js';
import { safeText } from './untrusted.js';

/**
 * list_agents rendering: one line per agent. Never includes system_prompt.
 * Agent names/descriptions are written by the local user, still sanitized.
 */

export type AgentListItem = Pick<Agent, 'id' | 'name' | 'description' | 'provider' | 'model' | 'enabled'>;

export interface AgentLine {
  name: string;
  id: string;
  model: string;
  enabled: boolean;
  description?: string;
}

const LIMITS = { name: 80, id: 40, model: 120, description: 100 } as const;

export function toAgentLines(agents: readonly AgentListItem[], includeDisabled: boolean): AgentLine[] {
  return agents
    .filter((a) => includeDisabled || a.enabled)
    .map((a) => {
      const line: AgentLine = {
        name: safeText(a.name, LIMITS.name, { oneLine: true }) || '(unnamed)',
        id: safeText(a.id, LIMITS.id, { oneLine: true }),
        model: safeText(`${a.provider}/${a.model}`, LIMITS.model, { oneLine: true }),
        enabled: a.enabled,
      };
      const description = safeText(a.description, LIMITS.description, { oneLine: true });
      if (description) line.description = description;
      return line;
    });
}

function renderAgent(a: AgentLine): string {
  return `- ${a.name} (id ${a.id}, ${a.model})${a.enabled ? '' : ' — disabled'}${a.description ? `: ${a.description}` : ''}`;
}

/** Text for list_agents. An empty list returns the catalog's non-error "no agents" message. */
export function formatAgents(agents: readonly AgentListItem[], opts: { includeDisabled: boolean }): string {
  if (agents.length === 0) return messages.noAgents();
  const lines = toAgentLines(agents, opts.includeDisabled);
  if (lines.length === 0) {
    return `No enabled agents (${agents.length} disabled). Enable one in DevDigest → Agents, or call list_agents with include_disabled=true.`;
  }
  const { kept, dropped } = applyBudget(lines.map(renderAgent), MAX_CHARS - OMITTED_LINE_RESERVE);
  if (dropped > 0) kept.push(`${dropped} more agents omitted.`);
  return kept.join('\n');
}
