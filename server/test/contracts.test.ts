import { describe, it, expect } from 'vitest';
import {
  Review,
  Finding,
  Intent,
  BlastRadius,
  Risks,
  PrHistory,
  SmartDiff,
  SmartDiffRole,
  Conformance,
  OnboardingTour,
  EvalRun,
  MemoryItem,
  RunTrace,
  Settings,
  Repo,
  PrDetail,
  PrIntentRecord,
  PrIntentResponse,
  FEATURE_MODELS,
  ContextAttachmentsInput,
  ProjectDocList,
} from '@devdigest/shared';

/**
 * Contract tests — parse/round-trip the fixtures from data.jsx/data2.jsx
 * so feature agents can rely on the schemas matching the prototype data.
 */
describe('AI contracts parse fixtures', () => {
  it('Review + Finding (data.jsx VERDICT/FINDINGS)', () => {
    const review = Review.parse({
      verdict: 'request_changes',
      summary: 'Two blockers before merge.',
      score: 61,
      findings: [
        {
          id: 'f1',
          severity: 'CRITICAL',
          category: 'security',
          title: 'Hardcoded Stripe secret key in commit',
          file: 'src/config.ts',
          start_line: 12,
          end_line: 12,
          rationale: 'Line 12 contains a literal `sk_live_` Stripe key.',
          suggestion: 'Move to env and rotate.',
          confidence: 0.98,
          kind: 'secret_leak',
        },
      ],
    });
    expect(review.findings).toHaveLength(1);
    expect(review.score).toBe(61);
  });

  it('lethal-trifecta Finding variant', () => {
    const f = Finding.parse({
      id: 'f2',
      severity: 'CRITICAL',
      category: 'security',
      title: 'Lethal trifecta',
      file: 'src/api/public/webhooks.ts',
      start_line: 61,
      end_line: 74,
      rationale: 'all three legs present',
      confidence: 0.79,
      kind: 'lethal_trifecta',
      trifecta_components: ['private_data_access', 'untrusted_input', 'exfil_path'],
      evidence: [{ component: 'untrusted_input', file: 'src/api/public/webhooks.ts', line: 61 }],
    });
    expect(f.trifecta_components).toContain('exfil_path');
  });

  it('Intent / BlastRadius / Risks / PrHistory', () => {
    expect(() =>
      Intent.parse({ intent: 'x', in_scope: ['a'], out_of_scope: ['b'] }),
    ).not.toThrow();
    expect(() =>
      BlastRadius.parse({
        changed_symbols: [{ name: 'rateLimit', file: 'a.ts', kind: 'function' }],
        downstream: [
          {
            symbol: 'rateLimit',
            callers: [{ name: 'publicRouter', file: 'b.ts', line: 23 }],
            endpoints_affected: ['GET /x'],
            crons_affected: ['c'],
          },
        ],
        summary: 's',
      }),
    ).not.toThrow();
    expect(() =>
      Risks.parse({
        risks: [{ kind: 'security', title: 't', explanation: 'e', severity: 'high', file_refs: [] }],
      }),
    ).not.toThrow();
    expect(() =>
      PrHistory.parse({
        history: [
          {
            pr_number: 401,
            title: 't',
            merged_at: '2026-03-18',
            author: 'a',
            files_overlap: [],
            notes: 'n',
          },
        ],
      }),
    ).not.toThrow();
  });

  it('SmartDiff (data.jsx DIFF)', () => {
    const d = SmartDiff.parse({
      groups: [
        {
          role: 'core',
          files: [{ path: 'a.ts', additions: 84, deletions: 0, finding_lines: [28, 52] }],
        },
      ],
      split_suggestion: { too_big: false, total_lines: 285, proposed_splits: [] },
    });
    expect(d.groups[0]!.role).toBe('core');
  });

  it('SmartDiff accepts tests/docs roles in reviewer order and rejects unknown roles', () => {
    expect(SmartDiffRole.options).toEqual(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
    const d = SmartDiff.parse({
      groups: [
        { role: 'tests', files: [{ path: 'a.test.ts', additions: 3, deletions: 1, finding_lines: [] }] },
        { role: 'docs', files: [{ path: 'README.md', additions: 2, deletions: 0, finding_lines: [] }] },
      ],
      split_suggestion: { too_big: false, total_lines: 6, proposed_splits: [] },
    });
    expect(d.groups.map((g) => g.role)).toEqual(['tests', 'docs']);
    expect(
      SmartDiff.safeParse({
        groups: [{ role: 'misc', files: [] }],
        split_suggestion: { too_big: false, total_lines: 0, proposed_splits: [] },
      }).success,
    ).toBe(false);
  });

  it('Conformance / Onboarding / EvalRun / MemoryItem', () => {
    expect(() =>
      Conformance.parse({
        spec_id: 's1',
        spec_title: 'Spec',
        items: [{ requirement: 'r', status: 'implemented' }],
        completeness_pct: 80,
      }),
    ).not.toThrow();
    // M5: the pre-feature onboarding shape no longer parses (AC-10 → "no tour yet").
    expect(
      OnboardingTour.safeParse({
        sections: [{ kind: 'architecture', title: 'T', body: 'b', links: [] }],
      }).success,
    ).toBe(false);
    expect(() =>
      EvalRun.parse({
        recall: 0.82,
        precision: 0.91,
        citation_accuracy: 0.95,
        traces_passed: 17,
        traces_total: 20,
        duration_ms: 12000,
        cost_usd: 0.23,
        per_trace: [{ name: 't01', pass: true, expected: 'x', actual: 'x' }],
      }),
    ).not.toThrow();
    expect(() =>
      MemoryItem.parse({
        content: 'c',
        scope: 'team',
        kind: 'decision',
        confidence: 0.92,
        sources: [{ pr: 401, context: 'ctx' }],
      }),
    ).not.toThrow();
  });

  it('RunTrace (data2.jsx TRACE single-document)', () => {
    const trace = RunTrace.parse({
      config: { agent: 'Security Reviewer', version: 'v7', model: 'gpt-4.1', pr: 482, source: 'local' },
      stats: { duration_ms: 8200, tokens_in: 14820, tokens_out: 1240, findings: 3, grounding: '3/3 passed' },
      prompt_assembly: { system: 's', user: 'u' },
      tool_calls: [{ tool: 'read_file', args: "'src/config.ts'", meta: '1,240 bytes', ms: 120 }],
      raw_output: '{}',
      memory_pulled: [{ pr: 288, text: 'verified via stripe-signature' }],
      specs_read: ['specs/security-baseline.md'],
      log: [{ t: '00.00', kind: 'info', msg: 'started' }],
    });
    expect(trace.tool_calls).toHaveLength(1);
  });
});

describe('M3 intent contracts', () => {
  const baseTrace = {
    config: { agent: 'a', model: 'm' },
    stats: { duration_ms: 1, tokens_in: 0, tokens_out: 0, findings: 0, grounding: '0/0 passed' },
    prompt_assembly: { system: 's', user: 'u' },
    tool_calls: [],
    raw_output: '',
    memory_pulled: [],
    specs_read: [],
    log: [],
  };
  const record = {
    pr_id: 'p1',
    intent: 'Adds rate limiting to the public API.',
    in_scope: ['public endpoints'],
    out_of_scope: [],
    category: 'feat',
    breaking: false,
    confidence: 0.62,
    confidence_level: 'medium',
    documented: true,
    signals: [{ source: 'description', ref: null, note: 'states the goal' }],
    sources: [{ kind: 'description', ref: 'pr', via: 'pr', chars: 240, truncated: false }],
    unresolved_refs: [{ kind: 'link', ref: 'https://linear.app/x', host: 'linear.app', reason: 'external_host' }],
    risk_areas: [
      { kind: 'auth', label: 'Auth surface touched', origin: 'code' },
      { kind: 'performance', label: 'Adds Redis round-trip per request', origin: 'model' },
    ],
    provider: 'openrouter',
    model: 'deepseek/deepseek-v4-flash',
    cost_usd: 0.0004,
    input_hash: 'abc',
    head_sha: 'a1b2c3d',
    updated_at: '2026-11-28T00:00:00.000Z',
  };

  it('a legacy (pre-M3) trace without intent still parses', () => {
    const t = RunTrace.parse(baseTrace);
    expect(t.intent).toBeUndefined();
    expect(t.prompt_assembly.intent).toBeUndefined();
  });

  it('a trace with intent parses', () => {
    const t = RunTrace.parse({
      ...baseTrace,
      prompt_assembly: { system: 's', user: 'u', intent: '## PR intent' },
      intent: {
        category: 'feat',
        confidence: 0.62,
        confidence_level: 'medium',
        breaking: false,
        summary: 's',
        cached: true,
        sources: record.sources,
        unresolved_refs: record.unresolved_refs,
      },
    });
    expect(t.intent?.cached).toBe(true);
    expect(t.prompt_assembly.intent).toBe('## PR intent');
  });

  it('PrIntentRecord accepts a full record and rejects an unknown confidence_level', () => {
    expect(PrIntentRecord.parse(record).confidence_level).toBe('medium');
    expect(PrIntentRecord.safeParse({ ...record, confidence_level: 'x' }).success).toBe(false);
    expect(
      PrIntentRecord.safeParse({ ...record, risk_areas: Array(7).fill(record.risk_areas[0]) }).success,
    ).toBe(false);
    expect(PrIntentResponse.parse({ intent: null }).intent).toBeNull();
  });

  it('review_intent defaults to openrouter / deepseek-v4-flash', () => {
    const def = FEATURE_MODELS.find((f) => f.id === 'review_intent');
    expect(def?.defaultProvider).toBe('openrouter');
    expect(def?.defaultModel).toBe('deepseek/deepseek-v4-flash');
  });
});

describe('M5 project context contracts', () => {
  const preFeatureTrace = {
    config: { agent: 'a', model: 'm' },
    stats: { duration_ms: 1, tokens_in: 0, tokens_out: 0, findings: 0, grounding: '0/0 passed' },
    prompt_assembly: { system: 's', user: 'u' },
    tool_calls: [],
    raw_output: '',
    memory_pulled: [],
    specs_read: ['docs/intent-spec.md'],
    log: [],
  };

  it('a pre-feature trace without project context still parses', () => {
    const t = RunTrace.parse(preFeatureTrace);
    expect(t.project_context).toBeUndefined();
    expect(t.project_context_unavailable).toBeUndefined();
    expect(t.specs_read).toEqual(['docs/intent-spec.md']);
  });

  it('a trace with project context entries parses', () => {
    const t = RunTrace.parse({
      ...preFeatureTrace,
      prompt_assembly: { system: 's', user: 'u', specs: '## Project context' },
      project_context: [
        {
          path: 'docs/архітектура.md',
          source_kind: 'agent',
          source_name: 'Reviewer',
          commit_sha: 'abc123',
          tokens: 120,
          truncated: false,
          status: 'sent',
        },
        {
          path: 'specs/big.md',
          source_kind: 'skill',
          source_name: 'security',
          commit_sha: 'abc123',
          tokens: 9000,
          truncated: true,
          status: 'skipped',
          skip_reason: 'budget',
        },
      ],
    });
    expect(t.project_context).toHaveLength(2);
    expect(t.project_context?.[1]?.skip_reason).toBe('budget');
  });

  it('a trace with project context unavailable parses; an unknown reason is rejected', () => {
    expect(
      RunTrace.parse({ ...preFeatureTrace, project_context: [], project_context_unavailable: 'no_clone' })
        .project_context_unavailable,
    ).toBe('no_clone');
    expect(
      RunTrace.safeParse({ ...preFeatureTrace, project_context_unavailable: 'other' }).success,
    ).toBe(false);
  });

  it('ProjectDocList parses a scanned list', () => {
    const list = ProjectDocList.parse({
      state: 'ok',
      commit_sha: 'abc123',
      scanned_at: '2026-12-06T00:00:00.000Z',
      total_found: 1,
      docs: [
        { path: 'INSIGHTS.md', category: 'insights', size_bytes: 10, tokens: 5, truncated: false, unreadable: null },
      ],
      used_by: { 'INSIGHTS.md': { agents: 1, skills: 0 } },
    });
    expect(list.docs[0]?.category).toBe('insights');
  });

  it('ContextAttachmentsInput rejects duplicate paths and more than 500 paths', () => {
    expect(ContextAttachmentsInput.safeParse({ repo_id: 'r1', paths: ['a.md', 'b.md'] }).success).toBe(true);
    expect(ContextAttachmentsInput.safeParse({ repo_id: 'r1', paths: ['a.md', 'a.md'] }).success).toBe(false);
    const many = Array.from({ length: 501 }, (_, i) => `d${i}.md`);
    expect(ContextAttachmentsInput.safeParse({ repo_id: 'r1', paths: many }).success).toBe(false);
  });
});

describe('platform DTOs', () => {
  it('Settings defaults + passthrough', () => {
    const s = Settings.parse({ extra_key: 'x' });
    expect(s.theme).toBe('dark');
    expect((s as Record<string, unknown>).extra_key).toBe('x');
  });

  it('Repo + PrDetail', () => {
    expect(() =>
      Repo.parse({
        id: 'r1',
        workspace_id: 'w1',
        owner: 'acme',
        name: 'payments-api',
        full_name: 'acme/payments-api',
        default_branch: 'main',
        clone_path: null,
        last_polled_at: null,
        created_by: null,
      }),
    ).not.toThrow();
    expect(() =>
      PrDetail.parse({
        number: 482,
        title: 't',
        author: 'a',
        branch: 'b',
        base: 'main',
        head_sha: 'sha',
        additions: 1,
        deletions: 0,
        files_count: 1,
        status: 'open',
        files: [],
        commits: [],
      }),
    ).not.toThrow();
  });
});
