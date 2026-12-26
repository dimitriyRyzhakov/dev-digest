import { describe, expect, it } from 'vitest';
import {
  buildFiles,
  buildWorkflow,
  foreignManifest,
  manifestFileFor,
  slugFor,
  type CiAgent,
} from '../src/modules/ci/domain.js';

const AGENT: CiAgent = {
  id: '12345678-0000-0000-0000-000000000000',
  name: 'Security Reviewer',
  version: 7,
  provider: 'openrouter',
  model: 'deepseek/deepseek-v4-flash',
  systemPrompt: 'Review.',
  strategy: 'single-pass',
  ciFailOn: 'critical',
};

const skill = (id: string, name: string) => ({ id, name, body: `# ${name}` });

describe('ci domain', () => {
  it('turns any name into a safe file name', () => {
    expect(slugFor('Security Reviewer', 'x')).toBe('security-reviewer');
    expect(slugFor('../../.github/workflows/evil', 'x')).toBe('github-workflows-evil');
    expect(slugFor('Рев’юер', 'agent-1')).toBe('agent-1');
    expect(slugFor(`${'a'.repeat(59)}-b`, 'x')).toMatch(/^[a-z0-9][a-z0-9-]*[a-z0-9]$/);
    expect(manifestFileFor({ ...AGENT, name: '日本語' })).toBe('agent-12345678.yaml');
  });

  it('lists every exported file; only the workflow is editable', () => {
    const files = buildFiles({
      agent: AGENT,
      manifestFile: 'security-reviewer.yaml',
      skills: [skill('s1', 'Secrets'), skill('s2', 'secrets!'), skill('s3', '../../etc/passwd')],
      runner: '/* runner */',
      workflow: 'name: x',
    });
    expect(files.map((f) => f.path)).toEqual([
      '.devdigest/agents/security-reviewer.yaml',
      '.devdigest/skills/secrets.md',
      '.devdigest/skills/secrets-2.md',
      '.devdigest/skills/etc-passwd.md',
      '.devdigest/memory.jsonl',
      '.devdigest/runner/index.mjs',
      '.github/workflows/devdigest-review.yml',
    ]);
    expect(files.filter((f) => f.editable).map((f) => f.path)).toEqual([
      '.github/workflows/devdigest-review.yml',
    ]);
    expect(files.find((f) => f.path.endsWith('memory.jsonl'))!.contents).toBe('');
    expect(files[0]!.contents).toContain('skills: ["secrets","secrets-2","etc-passwd"]');
  });

  it('names secrets only through the secrets context', () => {
    const wf = buildWorkflow({ triggers: ['opened'], postAs: 'none' });
    expect(wf).toContain('OPENROUTER_API_KEY: ${{ secrets.OPENROUTER_API_KEY }}');
    expect(wf).toContain('DEVDIGEST_POST_AS: none');
    expect(wf).not.toContain('devdigest/review-action');
  });

  it('finds a manifest of another agent', () => {
    expect(foreignManifest(['mine.yaml', 'README.md'], 'mine.yaml')).toBeNull();
    expect(foreignManifest(['mine.yaml', 'other.yml'], 'mine.yaml')).toBe('other.yml');
  });
});
