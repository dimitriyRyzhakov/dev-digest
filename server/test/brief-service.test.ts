import { describe, it, expect, beforeEach } from 'vitest';
import type { BlastRadius, PrBrief, PrIntentRecord, StructuredRequest } from '@devdigest/shared';
import { MockLLMProvider } from '../src/adapters/mocks.js';
import { wrapUntrusted } from '../src/platform/prompt.js';
import { AppError, ExternalServiceError, NotFoundError } from '../src/platform/errors.js';
import { BriefService } from '../src/modules/brief/service.js';
import type { BriefDeps, BriefLog, BriefPullContext, BriefStore } from '../src/modules/brief/ports.js';

const HEAD = 'h'.repeat(40);

const CTX: BriefPullContext = {
  pull: { id: 'p1', number: 7, title: 'Add rate limiting', body: 'Closes #3', headSha: HEAD, base: 'main' },
  repo: { id: 'r1', owner: 'acme', name: 'app', fullName: 'acme/app', clonePath: null },
  files: [{ path: 'src/limiter.ts', additions: 10, deletions: 2 }],
};

const INTENT: PrIntentRecord = {
  pr_id: 'p1',
  intent: 'Add rate limiting',
  in_scope: [],
  out_of_scope: [],
  category: 'feat',
  breaking: false,
  confidence: 0.8,
  confidence_level: 'high',
  documented: true,
  signals: [],
  sources: [],
  unresolved_refs: [],
  risk_areas: [],
  head_sha: HEAD,
  updated_at: '2026-12-07T00:00:00.000Z',
};

const BLAST: BlastRadius = {
  changed_symbols: [{ name: 'limit', file: 'src/limiter.ts', kind: 'const' }],
  downstream: [
    { symbol: 'limit', callers: [{ name: 'h', file: 'src/api.ts', line: 4 }], endpoints_affected: [], crons_affected: [] },
  ],
  summary: '1 symbol',
};

const DRAFT = {
  summary: 'Adds a limiter.',
  risks: [{ title: 'Throttle', file: 'src/limiter.ts', line: 3, severity: 'high', explanation: 'May block users.' }],
  review_focus: [
    { file: 'src/api.ts', line: null, reason: 'caller' },
    { file: 'src/limiter.ts', line: 3, reason: 'core' },
  ],
};

const OLD_BRIEF: PrBrief = {
  summary: 'old',
  risks: [],
  review_focus: [],
  head_sha: 'old',
  missing_inputs: [],
  model: 'gpt-4.1',
  cost_usd: null,
  tokens_in: 1,
  tokens_out: 1,
  generated_at: '2026-01-01T00:00:00.000Z',
};

class MemStore implements BriefStore {
  briefs = new Map<string, PrBrief>();
  saves = 0;
  ctx: BriefPullContext | undefined = CTX;
  async getPullContext(ws: string, prId: string) {
    return ws === 'ws' && prId === 'p1' ? this.ctx : undefined;
  }
  async get(prId: string) {
    return this.briefs.get(prId);
  }
  async save(prId: string, brief: PrBrief) {
    this.saves += 1;
    this.briefs.set(prId, brief);
  }
}

class Log implements BriefLog {
  lines: { level: string; fields: Record<string, unknown>; msg: string }[] = [];
  info(fields: Record<string, unknown>, msg: string) {
    this.lines.push({ level: 'info', fields, msg });
  }
  warn(fields: Record<string, unknown>, msg: string) {
    this.lines.push({ level: 'warn', fields, msg });
  }
}

let store: MemStore;
let llm: MockLLMProvider;

function build(over: Partial<BriefDeps> = {}) {
  const deps: BriefDeps = {
    store,
    intent: async () => INTENT,
    blast: async () => BLAST,
    smartDiff: async () => ({ groups: [], split_suggestion: { too_big: false, total_lines: 0, proposed_splits: [] } }),
    hunks: async () => ({
      raw: '',
      files: [
        {
          path: 'src/limiter.ts',
          additions: 10,
          deletions: 2,
          hunks: [{ file: 'src/limiter.ts', oldStart: 1, oldLines: 1, newStart: 1, newLines: 10, newLineNumbers: [] }],
        },
      ],
    }),
    issues: async () => [],
    specs: async () => [],
    tokens: { count: (s) => Math.ceil(s.length / 4) },
    resolveModel: async () => ({ provider: 'openai', model: 'gpt-4.1' }),
    llm: async () => llm,
    systemPrompt: async () => 'SYSTEM',
    wrap: wrapUntrusted,
    timeoutMs: 1_000,
    now: () => new Date('2026-12-07T10:00:00.000Z'),
    ...over,
  };
  return new BriefService(deps);
}

const structuredCalls = () => llm.calls.filter((c) => c.method === 'completeStructured');

beforeEach(() => {
  store = new MemStore();
  llm = new MockLLMProvider('openai', { structuredBySchema: { PrBriefDraft: DRAFT } });
});

describe('BriefService.get', () => {
  it('no stored brief → { brief: null } with no model call (AC-2)', async () => {
    expect(await build().get('ws', 'p1')).toEqual({ brief: null });
    expect(llm.calls).toEqual([]);
  });

  it('returns the stored brief whatever the head SHA (AC-16); unknown PR → 404', async () => {
    store.briefs.set('p1', OLD_BRIEF);
    expect(await build().get('ws', 'p1')).toEqual({ brief: OLD_BRIEF });
    await expect(build().get('other', 'p1')).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('BriefService.generate', () => {
  it('makes exactly one structured call with maxRetries 0 and stores the grounded brief (AC-3)', async () => {
    const log = new Log();
    const res = await build().generate('ws', 'p1', log);
    const calls = structuredCalls();
    expect(calls).toHaveLength(1);
    const req = calls[0]!.req as StructuredRequest<unknown>;
    expect(req.maxRetries).toBe(0);
    expect(req.schemaName).toBe('PrBriefDraft');
    expect(res.brief).toMatchObject({
      summary: 'Adds a limiter.',
      head_sha: HEAD,
      missing_inputs: [],
      model: 'gpt-4.1',
      cost_usd: 0.001,
      tokens_in: 100,
      tokens_out: 50,
      generated_at: '2026-12-07T10:00:00.000Z',
    });
    expect(res.brief!.review_focus).toEqual([
      { file: 'src/api.ts', line: 4, reason: 'caller' },
      { file: 'src/limiter.ts', line: 3, reason: 'core' },
    ]);
    expect(store.briefs.get('p1')).toEqual(res.brief);
    // AC-28 — one result line.
    const result = log.lines.filter((l) => l.msg === 'brief: generated');
    expect(result).toHaveLength(1);
    expect(result[0]!.fields).toMatchObject({ model: 'gpt-4.1', tokensIn: 100, tokensOut: 50, costUsd: 0.001, dropped: 0 });
  });

  it('two concurrent generations for one PR share one model call and one result (AC-18, D1)', async () => {
    const service = build();
    const [a, b] = await Promise.all([service.generate('ws', 'p1', new Log()), service.generate('ws', 'p1', new Log())]);
    expect(structuredCalls()).toHaveLength(1);
    expect(a).toBe(b);
    // After it settles, a new request generates again.
    await service.generate('ws', 'p1', new Log());
    expect(structuredCalls()).toHaveLength(2);
  });

  it('LLM failure → stable llm_error, nothing saved, the old brief kept (AC-23, E9/E10)', async () => {
    store.briefs.set('p1', OLD_BRIEF);
    llm = new MockLLMProvider('openai', { structuredBySchema: { PrBriefDraft: { summary: 1 } } });
    const err = await build().generate('ws', 'p1', new Log()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ExternalServiceError);
    expect((err as AppError).details).toEqual({ reason: 'llm_error' });
    expect((err as Error).message).not.toContain('fixture');
    expect(store.saves).toBe(0);
    expect(store.briefs.get('p1')).toEqual(OLD_BRIEF);
  });

  it('missing key (AppError from the provider factory) is passed through, nothing saved', async () => {
    const err = await build({
      llm: async () => {
        throw new AppError('config_error', 'OPENAI_API_KEY is not configured', 500);
      },
    })
      .generate('ws', 'p1', new Log())
      .catch((e: unknown) => e);
    expect((err as AppError).code).toBe('config_error');
    expect(store.saves).toBe(0);
  });

  it('a hung model call → brief_timeout 504', async () => {
    const hung = new MockLLMProvider('openai');
    hung.completeStructured = () => new Promise(() => undefined);
    const err = await build({ llm: async () => hung, timeoutMs: 20 })
      .generate('ws', 'p1', new Log())
      .catch((e: unknown) => e);
    expect((err as AppError).code).toBe('brief_timeout');
    expect((err as AppError).statusCode).toBe(504);
    expect(store.saves).toBe(0);
  });

  it('no intent + blast throws → still generated, both listed as missing (AC-20)', async () => {
    const res = await build({
      intent: async () => null,
      blast: async () => {
        throw new Error('index gone');
      },
    }).generate('ws', 'p1', new Log());
    expect(res.brief!.missing_inputs).toEqual(['no_intent', 'blast_unavailable']);
    // Blast-only file is no longer valid without the blast map.
    expect(res.brief!.review_focus.map((f) => f.file)).toEqual(['src/limiter.ts']);
  });

  it('stale intent → intent_stale (AC-21)', async () => {
    const res = await build({ intent: async () => ({ ...INTENT, head_sha: 'older' }) }).generate('ws', 'p1', new Log());
    expect(res.brief!.missing_inputs).toEqual(['intent_stale']);
  });

  it('all items dropped → empty lists, drops counted in the log (E11)', async () => {
    llm = new MockLLMProvider('openai', {
      structuredBySchema: {
        PrBriefDraft: {
          summary: 's',
          risks: [{ title: 't', file: 'ghost.ts', line: 1, severity: 'low', explanation: 'e' }],
          review_focus: [{ file: '.env', line: null, reason: 'r' }],
        },
      },
    });
    const log = new Log();
    const res = await build().generate('ws', 'p1', log);
    expect(res.brief!.risks).toEqual([]);
    expect(res.brief!.review_focus).toEqual([]);
    expect(log.lines.find((l) => l.msg === 'brief: generated')!.fields.dropped).toBe(2);
  });

  it('0 changed files → empty lists and no_changed_files (AC-27)', async () => {
    store.ctx = { ...CTX, files: [] };
    const res = await build().generate('ws', 'p1', new Log());
    expect(res.brief!.missing_inputs).toContain('no_changed_files');
    expect(res.brief!.risks).toEqual([]);
    expect(res.brief!.review_focus).toEqual([]);
  });

  it('a failed generation does not block the next one for the PR (single-flight entry released)', async () => {
    const service = build();
    llm = new MockLLMProvider('openai', { structuredBySchema: { PrBriefDraft: { bad: true } } });
    await expect(service.generate('ws', 'p1', new Log())).rejects.toBeInstanceOf(ExternalServiceError);
    llm = new MockLLMProvider('openai', { structuredBySchema: { PrBriefDraft: DRAFT } });
    const res = await service.generate('ws', 'p1', new Log());
    expect(res.brief!.summary).toBe('Adds a limiter.');
    expect(store.saves).toBe(1);
  });

  it('a new generation replaces the stored brief (refresh, AC-17)', async () => {
    store.briefs.set('p1', OLD_BRIEF);
    const res = await build().generate('ws', 'p1', new Log());
    expect(store.briefs.get('p1')).toEqual(res.brief);
    expect(store.briefs.get('p1')!.head_sha).toBe(HEAD);
  });

  it('clips an over-long summary and nulls a line outside the changed hunks before storing (AC-6, AC-11)', async () => {
    llm = new MockLLMProvider('openai', {
      structuredBySchema: {
        PrBriefDraft: {
          summary: 's'.repeat(5_000),
          risks: [{ title: 't', file: 'src/limiter.ts', line: 500, severity: 'low', explanation: 'e' }],
          review_focus: [],
        },
      },
    });
    const res = await build().generate('ws', 'p1', new Log());
    expect(res.brief!.summary.length).toBeLessThanOrEqual(600);
    expect(res.brief!.risks[0]).toMatchObject({ file: 'src/limiter.ts', line: null });
  });

  it('never sends a hunk body to the model (AC-29)', async () => {
    const secret = '+export const SECRET_HUNK_LINE = 42;';
    await build({
      hunks: async () => ({
        raw: `@@ -1 +1 @@\n${secret}`,
        files: [{ path: 'src/limiter.ts', additions: 1, deletions: 0, hunks: [] }],
      }),
    }).generate('ws', 'p1', new Log());
    const req = structuredCalls()[0]!.req as StructuredRequest<unknown>;
    expect(JSON.stringify(req.messages)).not.toContain('SECRET_HUNK_LINE');
  });

  it('keeps the model input within 8,000 tokens and lists what was cut (AC-30, NFR-1)', async () => {
    const big = 'lorem ipsum '.repeat(8_000);
    const tokens = { count: (s: string) => Math.ceil(s.length / 4) };
    store.ctx = {
      ...CTX,
      files: Array.from({ length: 150 }, (_, i) => ({ path: `src/${'d'.repeat(90)}/f${i}.ts`, additions: 1, deletions: 1 })),
    };
    await build({
      tokens,
      issues: async () => [{ number: 3, title: 'i', body: big, truncated: false }],
      specs: async () => Array.from({ length: 6 }, (_, i) => ({ path: `specs/${i}.md`, text: big })),
    }).generate('ws', 'p1', new Log());
    const req = structuredCalls()[0]!.req as StructuredRequest<unknown>;
    const sent = (req.messages as { content: string }[]).map((m) => m.content).join('\n');
    expect(tokens.count(sent)).toBeLessThanOrEqual(8_000);
    expect(structuredCalls()).toHaveLength(1);
    expect(store.briefs.get('p1')!.missing_inputs).toContain('specs_cut');
  });

  it('degraded blast with no data → blast_degraded listed, only PR files valid (EC-5)', async () => {
    const empty = { changed_symbols: [], downstream: [], summary: '', degraded: true, reason: 'flag_off' } as const;
    const res = await build({ blast: async () => ({ ...empty }) }).generate('ws', 'p1', new Log());
    expect(res.brief!.missing_inputs).toEqual(['blast_degraded']);
    expect(res.brief!.review_focus.map((f) => f.file)).toEqual(['src/limiter.ts']);
  });

  it('grounds only against files actually sent: a PR file beyond the files cap is dropped (SR-2)', async () => {
    store.ctx = {
      ...CTX,
      files: [
        ...Array.from({ length: 150 }, (_, i) => ({ path: `src/f${i}.ts`, additions: 5, deletions: 1 })),
        { path: 'src/unsent.ts', additions: 0, deletions: 0 }, // smallest → beyond the 150-file cap
      ],
    };
    llm = new MockLLMProvider('openai', {
      structuredBySchema: {
        PrBriefDraft: {
          summary: 's',
          risks: [{ title: 't', file: 'src/unsent.ts', line: null, severity: 'low', explanation: 'e' }],
          review_focus: [
            { file: 'src/unsent.ts', line: null, reason: 'not sent' },
            { file: 'src/f0.ts', line: null, reason: 'sent' },
          ],
        },
      },
    });
    const log = new Log();
    const res = await build().generate('ws', 'p1', log);
    const req = structuredCalls()[0]!.req as StructuredRequest<unknown>;
    expect(JSON.stringify(req.messages)).not.toContain('src/unsent.ts');
    expect(res.brief!.risks).toEqual([]);
    expect(res.brief!.review_focus.map((f) => f.file)).toEqual(['src/f0.ts']);
    expect(log.lines.find((l) => l.msg === 'brief: generated')!.fields.dropped).toBe(2);
  });

  it('after callers_cut a caller-only blast file is no longer valid (SR-2)', async () => {
    // Over budget only while the callers block is in the prompt → the budget cuts callers.
    const tokens = { count: (s: string) => (s.includes(' calls limit') ? 1_000_000 : 1) };
    const res = await build({ tokens }).generate('ws', 'p1', new Log());
    expect(res.brief!.missing_inputs).toContain('callers_cut');
    // DRAFT focus: src/api.ts (caller only, cut) + src/limiter.ts (PR file).
    expect(res.brief!.review_focus.map((f) => f.file)).toEqual(['src/limiter.ts']);
  });

  it('unknown PR → 404 and no model call', async () => {
    await expect(build().generate('ws', 'nope', new Log())).rejects.toBeInstanceOf(NotFoundError);
    expect(structuredCalls()).toEqual([]);
  });
});
