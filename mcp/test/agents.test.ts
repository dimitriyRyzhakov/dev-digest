import { describe, expect, it } from 'vitest';
import { matchAgent, resolveAgent } from '../src/domain/agents.js';
import { ToolError } from '../src/domain/errors.js';
import { formatAgents, type AgentListItem } from '../src/format/agents.js';

const agent = (id: string, name: string, enabled = true): AgentListItem => ({
  id,
  name,
  enabled,
  description: `${name} reviewer`,
  provider: 'openrouter',
  model: 'deepseek/deepseek-v4-flash',
});

const agents = [
  agent('11111111-1111-4111-8111-111111111111', 'Security'),
  agent('22222222-2222-4222-8222-222222222222', 'Style'),
  agent('33333333-3333-4333-8333-333333333333', 'style'),
  agent('44444444-4444-4444-8444-444444444444', 'Legacy', false),
];

describe('matchAgent', () => {
  it('matches by exact id first', () => {
    expect(matchAgent(agents, '22222222-2222-4222-8222-222222222222')).toEqual({ kind: 'match', agent: agents[1] });
  });

  it('matches a name case-insensitively', () => {
    expect(matchAgent(agents, '  security ')).toEqual({ kind: 'match', agent: agents[0] });
  });

  it('reports an ambiguous name with all ids', () => {
    expect(matchAgent(agents, 'STYLE')).toEqual({
      kind: 'ambiguous',
      ids: ['22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333'],
    });
  });

  it('reports a disabled agent', () => {
    expect(matchAgent(agents, 'legacy')).toEqual({ kind: 'disabled', agent: agents[3] });
  });

  it('reports not found, including empty input and partial names', () => {
    expect(matchAgent(agents, 'Secur')).toEqual({ kind: 'not_found' });
    expect(matchAgent(agents, '   ')).toEqual({ kind: 'not_found' });
    expect(matchAgent([], 'Security')).toEqual({ kind: 'not_found' });
  });
});

describe('resolveAgent', () => {
  it('returns the enabled agent', () => {
    expect(resolveAgent(agents, 'Security')).toBe(agents[0]);
  });

  it.each([
    ['nope', /Agent "nope" not found\. Call list_agents/],
    ['style', /matches several agents \(ids 2222.*, 3333.*\)\. Pass the id\./],
    ['Legacy', /Agent "Legacy" is disabled\. Enable it in DevDigest → Agents/],
  ])('throws the catalog error for %s', (input, message) => {
    expect(() => resolveAgent(agents, input)).toThrow(ToolError);
    expect(() => resolveAgent(agents, input)).toThrow(message);
  });
});

describe('formatAgents', () => {
  it('lists enabled agents, one line each, without disabled ones', () => {
    const text = formatAgents(agents, { includeDisabled: false });
    expect(text.split('\n')).toEqual([
      '- Security (id 11111111-1111-4111-8111-111111111111, openrouter/deepseek/deepseek-v4-flash): Security reviewer',
      '- Style (id 22222222-2222-4222-8222-222222222222, openrouter/deepseek/deepseek-v4-flash): Style reviewer',
      '- style (id 33333333-3333-4333-8333-333333333333, openrouter/deepseek/deepseek-v4-flash): style reviewer',
    ]);
  });

  it('marks disabled agents when asked', () => {
    expect(formatAgents(agents, { includeDisabled: true })).toContain('— disabled');
  });

  it('returns the no-agents message for an empty list', () => {
    expect(formatAgents([], { includeDisabled: false })).toBe(
      'No agents configured. Create one in DevDigest → Agents (http://localhost:3000).',
    );
  });

  it('points to include_disabled when all agents are disabled', () => {
    expect(formatAgents([agents[3]!], { includeDisabled: false })).toMatch(/include_disabled=true/);
  });

  it('one-lines and clips names and descriptions', () => {
    const noisy = { ...agent('5', `Evil\nname ${'n'.repeat(200)}`), description: `line1\nline2 ${'d'.repeat(300)}` };
    const [line] = formatAgents([noisy], { includeDisabled: false }).split('\n');
    expect(line).toBeDefined();
    expect(formatAgents([noisy], { includeDisabled: false })).not.toContain('\nline2');
    expect(line!.length).toBeLessThan(300);
  });
});
