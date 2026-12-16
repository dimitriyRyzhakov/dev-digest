import { z } from 'zod';
import type {
  AgentEvalCaseResult,
  CompletionRequest,
  CompletionResult,
  Finding,
  LLMProvider,
  ModelInfo,
  StructuredRequest,
  StructuredResult,
} from '@devdigest/shared';
import type {
  EvalRunFinal,
  EvalRunSnapshot,
  EvalRunStore,
} from './runner.js';

/** Test doubles for the eval runner. Hermetic: no network, no model. */

export function stubFinding(
  file: string,
  start_line: number,
  end_line: number,
  title = 'stub finding',
): Finding {
  return {
    id: `${file}:${start_line}-${end_line}`,
    severity: 'WARNING',
    category: 'bug',
    title,
    file,
    start_line,
    end_line,
    rationale: 'stub',
    confidence: 0.9,
  };
}

export interface StubRule {
  /** Substring looked up in the system message. */
  marker: string;
  findings: Finding[];
}

export interface StubLLMOptions {
  rules?: StubRule[];
  /** Any message containing one of these substrings makes the call throw. */
  failWhenContains?: string[];
  /** Fired at the start of each structured call (tests mutate "live" state here). */
  onCall?: () => void;
  costUsd?: number | null;
}

/** Prompt-aware stub: findings are chosen by markers in the system prompt. */
export class StubLLMProvider implements LLMProvider {
  readonly id = 'openai' as const;
  /** When true any call throws — proves a code path never reaches the model. */
  armed = false;
  calls = 0;

  constructor(private readonly opts: StubLLMOptions = {}) {}

  async listModels(): Promise<ModelInfo[]> {
    return [];
  }

  async complete(_req: CompletionRequest): Promise<CompletionResult> {
    throw new Error('StubLLMProvider.complete is not supported');
  }

  async embed(): Promise<number[][]> {
    throw new Error('StubLLMProvider.embed is not supported');
  }

  async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    if (this.armed) throw new Error('StubLLMProvider is armed: model must not be called');
    this.calls += 1;
    this.opts.onCall?.();
    const all = req.messages.map((m) => m.content).join('\n');
    if (this.opts.failWhenContains?.some((m) => all.includes(m))) {
      throw new Error('stub LLM failure');
    }
    const system = req.messages.find((m) => m.role === 'system')?.content ?? '';
    const findings = (this.opts.rules ?? [])
      .filter((r) => system.includes(r.marker))
      .flatMap((r) => r.findings);
    const fixture = {
      verdict: findings.length > 0 ? 'comment' : 'approve',
      summary: 'stub review',
      score: findings.length > 0 ? 70 : 95,
      findings,
    };
    const data = (req.schema as z.ZodType<T>).parse(fixture);
    return {
      data,
      model: req.model,
      tokensIn: 10,
      tokensOut: 5,
      costUsd: this.opts.costUsd === undefined ? 0.01 : this.opts.costUsd,
      raw: JSON.stringify(fixture),
    } as StructuredResult<T>;
  }
}

export type StoreCall = 'loadSnapshot' | 'setStatus' | 'recordCaseResult' | 'bumpProgress' | 'finalize';

/** In-memory `EvalRunStore`. `loadSnapshot` returns a deep clone, like a DB read. */
export class InMemoryEvalRunStore implements EvalRunStore {
  /** Simulates the live (mutable) agent + cases; the run must not see edits to it. */
  live: EvalRunSnapshot;
  calls: StoreCall[] = [];
  statuses: string[] = [];
  results: AgentEvalCaseResult[] = [];
  progress: { done: number; total: number }[] = [];
  final: EvalRunFinal | null = null;

  constructor(private readonly frozen: EvalRunSnapshot) {
    this.live = structuredClone(frozen);
  }

  async loadSnapshot(): Promise<EvalRunSnapshot | null> {
    this.calls.push('loadSnapshot');
    return structuredClone(this.frozen);
  }
  async setStatus(_runId: string, status: 'running'): Promise<void> {
    this.calls.push('setStatus');
    this.statuses.push(status);
  }
  async recordCaseResult(_runId: string, result: AgentEvalCaseResult): Promise<void> {
    this.calls.push('recordCaseResult');
    this.results.push(result);
  }
  async bumpProgress(_runId: string, done: number, total: number): Promise<void> {
    this.calls.push('bumpProgress');
    this.progress.push({ done, total });
  }
  async finalize(_runId: string, final: EvalRunFinal): Promise<void> {
    this.calls.push('finalize');
    this.final = final;
  }
}

/** Builds a unified diff adding `lines` to `file` starting at line 1. */
export function addedFileDiff(file: string, lines: string[]): string {
  return [
    `diff --git a/${file} b/${file}`,
    'new file mode 100644',
    '--- /dev/null',
    `+++ b/${file}`,
    `@@ -0,0 +1,${lines.length} @@`,
    ...lines.map((l) => `+${l}`),
    '',
  ].join('\n');
}
