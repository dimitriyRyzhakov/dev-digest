import { randomUUID } from 'node:crypto';

export interface LLMProvider {
  complete(request: { model: string; system: string; user: string }): Promise<string>;
}

export type Risk = 'low' | 'medium' | 'high';

export interface PrSummary {
  id: string;
  createdAt: string;
  title: string;
  risk: Risk;
  highlights: string[];
}

export class SummaryParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SummaryParseError';
  }
}

const SYSTEM_PROMPT =
  'You summarise pull requests. Reply with JSON only: {"risk": "low" | "medium" | "high", "highlights": string[]}';

const RISKS: readonly Risk[] = ['low', 'medium', 'high'];

export async function summarizePullRequest(
  input: { title: string; diff: string },
  llm: LLMProvider,
  model = 'gpt-4o-mini',
): Promise<PrSummary> {
  if (!input.diff.trim()) throw new Error('diff is empty');

  const raw = await llm.complete({
    model,
    system: SYSTEM_PROMPT,
    user: `Title: ${input.title}\n\n${input.diff}`,
  });

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.trim().replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, ''));
  } catch {
    throw new SummaryParseError('LLM returned invalid JSON');
  }

  const { risk, highlights } = (parsed ?? {}) as { risk?: unknown; highlights?: unknown };
  if (typeof risk !== 'string' || !RISKS.includes(risk as Risk)) {
    throw new SummaryParseError(`Unknown risk level: ${String(risk)}`);
  }
  if (!Array.isArray(highlights) || !highlights.every((h) => typeof h === 'string')) {
    throw new SummaryParseError('highlights must be an array of strings');
  }

  return {
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    title: input.title,
    risk: risk as Risk,
    highlights: highlights.slice(0, 5),
  };
}
