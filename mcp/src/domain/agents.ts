import type { Agent } from '@devdigest/shared';
import { ToolError, messages } from './errors.js';

/** The agent fields matching needs; any `Agent` from GET /agents satisfies it. */
export type AgentRef = Pick<Agent, 'id' | 'name' | 'enabled'>;

export type AgentMatch<A extends AgentRef> =
  | { kind: 'match'; agent: A }
  | { kind: 'not_found' }
  | { kind: 'ambiguous'; ids: string[] }
  | { kind: 'disabled'; agent: A };

/**
 * Resolve the `agent` argument: exact id first, then case-insensitive exact
 * name. Several agents with that name → ambiguous (caller must pass the id).
 * A disabled agent is reported, never silently used.
 */
export function matchAgent<A extends AgentRef>(agents: readonly A[], input: string): AgentMatch<A> {
  const wanted = input.trim();
  if (wanted.length === 0) return { kind: 'not_found' };

  const byId = agents.find((a) => a.id === wanted);
  const candidates = byId ? [byId] : agents.filter((a) => a.name.trim().toLowerCase() === wanted.toLowerCase());

  if (candidates.length === 0) return { kind: 'not_found' };
  if (candidates.length > 1) return { kind: 'ambiguous', ids: candidates.map((a) => a.id) };
  const agent = candidates[0] as A;
  return agent.enabled ? { kind: 'match', agent } : { kind: 'disabled', agent };
}

/** `matchAgent` for tool handlers: returns the enabled agent or throws a catalog `ToolError`. */
export function resolveAgent<A extends AgentRef>(agents: readonly A[], input: string): A {
  const result = matchAgent(agents, input);
  switch (result.kind) {
    case 'match':
      return result.agent;
    case 'not_found':
      throw new ToolError(messages.agentNotFound(input));
    case 'ambiguous':
      throw new ToolError(messages.agentAmbiguous(input, result.ids));
    case 'disabled':
      throw new ToolError(messages.agentDisabled(input));
  }
}
