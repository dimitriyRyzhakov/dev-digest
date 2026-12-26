import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { loadAgentManifest } from './manifest.js';
import { buildManifest, buildWorkflow } from '../../server/src/modules/ci/domain.js';

/** The files the studio generates must be readable by this runner and by Actions. */
describe('export contract with server/src/modules/ci', () => {
  it('the runner loads the exported manifest unchanged', () => {
    const systemPrompt = 'Line one: "quoted" # not a comment\n  - indented\n\ttab, \'single\' and {{braces}}\n';
    const yaml = buildManifest(
      {
        id: 'a1',
        name: 'Security: "Reviewer" #1',
        version: 3,
        provider: 'openrouter',
        model: 'deepseek/deepseek-v4-flash',
        systemPrompt,
        strategy: 'single-pass',
        ciFailOn: 'warning',
      },
      ['secret-leakage', 'lethal-trifecta'],
    );
    const manifest = loadAgentManifest('agent.yaml', { readFile: () => yaml } as never);
    expect(manifest).toMatchObject({
      name: 'Security: "Reviewer" #1',
      system_prompt: systemPrompt,
      skills: ['secret-leakage', 'lethal-trifecta'],
      ci_fail_on: 'warning',
    });
  });

  it('the workflow is valid YAML that runs the bundled runner', () => {
    const wf = parse(buildWorkflow({ triggers: ['opened', 'reopened'], postAs: 'pr_comment' }));
    expect(wf.on).toEqual({ pull_request: { types: ['opened', 'reopened'] } });
    expect(wf.permissions).toEqual({ contents: 'read', 'pull-requests': 'write' });
    const { if: condition, steps } = wf.jobs.review;
    // Only forks are skipped: a skipped job passes a required check, so skipping
    // by branch name would let any code through (SEC-1).
    expect(condition).toBe('github.event.pull_request.head.repo.full_name == github.repository');
    // The PR's author controls its head and picks its base (SEC-2).
    const checkout = steps.find((s: { uses?: string }) => s.uses?.startsWith('actions/checkout'));
    expect(checkout.with).toEqual({
      ref: '${{ github.event.repository.default_branch }}',
      'persist-credentials': false,
    });
    const run = steps.find((s: { run?: string }) => s.run);
    expect(run.run.trim().split('\n').at(-1)).toBe('node .devdigest/runner/index.mjs');
    expect(run.env).toMatchObject({
      DEVDIGEST_POST_AS: 'pr_comment',
      OPENROUTER_API_KEY: '${{ secrets.OPENROUTER_API_KEY }}',
    });
    const upload = steps.find((s: { uses?: string }) => s.uses?.startsWith('actions/upload-artifact'));
    expect(upload.if).toBe('always()');
    expect(upload.with.path).toBe(run.env.DEVDIGEST_RESULT_PATH);
  });
});
