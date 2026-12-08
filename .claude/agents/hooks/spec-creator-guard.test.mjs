// Tests for spec-creator-guard. Run from the repo root: node --test '.claude/agents/hooks/*.test.mjs'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkCall, checkPath } from './spec-creator-guard.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../../..');
const GUARD = join(HERE, 'spec-creator-guard.mjs');

// A fixed past date keeps the hook-level probe below from colliding with real specs in the repo.
const spec = (id, status = 'draft') => `# Spec: x\nSpec ID: ${id}\nStatus: ${status}\nMilestone: M5\n`;
const DRAFT = spec('SPEC-2000-01-01');

const ALLOWED = [
  'specs/M5-2026-12-06-pr-brief.md',
  'specs/M5-2026-12-06-2-pr-brief.md',
  'server/specs/M6-2026-12-06-eval-pipeline.md',
  'client/specs/M5-2026-12-06-onboarding.md',
  'reviewer-core/specs/M7-2026-12-06-multi-agent.md',
  'mcp/specs/M8-2026-12-06-plugin-export.md',
  'specs/X-2026-12-06-flaky-retry.md',
  'server/specs/X-2026-12-06-2-log-noise.md',
];

const BLOCKED = [
  'specs/README.md',
  'client/specs/README.md',
  'client/specs/M4-blast-radius.md',
  'specs/M5-pr-brief.md',
  'specs/M5-2026-12-06-PR-Brief.md',
  'specs/m5-2026-12-06-pr-brief.md',
  'specs/M5-2026-12-06-pr-brief.txt',
  'specs/x-2026-12-06-fix.md',
  'specs/Y-2026-12-06-fix.md',
  'specs/X5-2026-12-06-fix.md',
  'specs/nested/M5-2026-12-06-pr-brief.md',
  'e2e/specs/M5-2026-12-06-x.md',
  'docs/specs/M5-2026-12-06-x.md',
  'server/src/app.ts',
  'client/src/specs/M5-2026-12-06-x.md',
  'server/specs/../src/M5-2026-12-06-x.md',
  '.claude/agents/spec-creator.md',
  'AGENTS.md',
  'server/INSIGHTS.md',
  '../outside.md',
  '/tmp/M5-2026-12-06-x.md',
  '',
];

test('spec locations pass', () => {
  for (const p of ALLOWED) assert.equal(checkPath(p, REPO).reason, undefined, p);
});

test('everything else is blocked with a reason', () => {
  for (const p of BLOCKED) assert.equal(typeof checkPath(p, REPO).reason, 'string', p);
  assert.equal(typeof checkPath(undefined, REPO).reason, 'string');
});

test('a new spec must be written as a draft', () => {
  const p = 'specs/M5-2000-01-01-new-thing.md';
  assert.equal(checkCall('Write', { file_path: p, content: DRAFT }, REPO), null);
  assert.match(checkCall('Write', { file_path: p, content: spec('SPEC-2000-01-01', 'approved') }, REPO), /draft/);
  assert.match(checkCall('Write', { file_path: p, content: '# Spec: x\nSpec ID: SPEC-2000-01-01\n' }, REPO), /draft/);
  assert.match(checkCall('Write', { file_path: p }, REPO), /content/);
  assert.match(checkCall('Edit', { file_path: p, old_string: 'a', new_string: 'b' }, REPO), /Write/);
});

test('only one Status line, and it says draft — no smuggled second line', () => {
  const p = 'specs/M5-2000-01-01-new-thing.md';
  const twoLines = `${DRAFT}\n## Open questions\nStatus: approved\n`;
  assert.match(checkCall('Write', { file_path: p, content: twoLines }, REPO), /exactly one/);
  assert.match(checkCall('Write', { file_path: p, content: DRAFT.replace('draft', '**approved**') }, REPO), /user's call/);
  assert.match(checkCall('Write', { file_path: p, content: DRAFT.replace('draft', '✅ implemented') }, REPO), /user's call/);
  assert.match(checkCall('Write', { file_path: p, content: DRAFT.replace('draft', 'ready') }, REPO), /stay "Status: draft"/);
});

test('Spec ID matches the file name and is unique across spec folders', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'sc-guard-'));
  try {
    mkdirSync(join(tmp, 'specs'));
    mkdirSync(join(tmp, 'client', 'specs'), { recursive: true });
    writeFileSync(join(tmp, 'client/specs/M5-2026-12-06-taken.md'), spec('SPEC-2026-12-06'));
    const ok = (p, id) => checkCall('Write', { file_path: p, content: spec(id) }, tmp);

    assert.match(ok('specs/M5-2026-12-06-other.md', 'SPEC-2026-12-06'), /already used by client\/specs\/M5-2026-12-06-taken\.md/);
    assert.equal(ok('specs/M5-2026-12-06-2-other.md', 'SPEC-2026-12-06-2'), null);
    assert.equal(ok('specs/X-2026-12-06-2-fix.md', 'SPEC-2026-12-06-2'), null);
    assert.equal(ok('client/specs/M5-2026-12-06-taken.md', 'SPEC-2026-12-06'), null, 'rewriting its own file is fine');
    assert.match(ok('specs/M5-2026-12-06-2-other.md', 'SPEC-2026-12-06'), /does not match the file name/);
    assert.match(ok('specs/M5-2026-12-06-other.md', 'SPEC-2026-12-07'), /does not match the file name/);
    assert.match(ok('specs/M5-2026-12-06-other.md', 'SPEC-2026-12-06-2'), /does not match the file name/);
    assert.match(ok('specs/M5-2026-12-06-other.md', 'spec-2026-12-06'), /Spec ID/);
    assert.match(checkCall('Write', { file_path: 'specs/M5-2026-12-06-2-x.md', content: 'Status: draft\n' }, tmp), /Spec ID/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('existing specs: only drafts are editable, status stays draft', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'sc-guard-'));
  try {
    mkdirSync(join(tmp, 'specs'));
    const draft = 'specs/M5-2026-12-06-draft.md';
    const approved = 'specs/M5-2026-12-06-2-approved.md';
    const implemented = 'specs/M5-2026-12-06-3-done.md';
    const noStatus = 'specs/M5-2026-12-06-4-nostatus.md';
    writeFileSync(join(tmp, draft), spec('SPEC-2026-12-06'));
    writeFileSync(join(tmp, approved), spec('SPEC-2026-12-06-2', 'approved'));
    writeFileSync(join(tmp, implemented), spec('SPEC-2026-12-06-3', 'implemented'));
    writeFileSync(join(tmp, noStatus), '# Spec: x\nSpec ID: SPEC-2026-12-06-4\n');
    const edit = (p, old_string, new_string, extra = {}) =>
      checkCall('Edit', { file_path: p, old_string, new_string, ...extra }, tmp);

    assert.equal(edit(draft, '# Spec: x', '# Spec: y'), null);
    assert.equal(checkCall('Write', { file_path: draft, content: spec('SPEC-2026-12-06') + '\n## Open questions\n' }, tmp), null);
    assert.equal(
      checkCall('MultiEdit', { file_path: draft, edits: [{ old_string: '# Spec: x', new_string: '# Spec: y' }, { old_string: 'M5', new_string: 'M6' }] }, tmp),
      null,
    );

    for (const p of [approved, implemented, noStatus]) {
      assert.match(edit(p, '# Spec: x', '# Spec: y'), /only specs with exactly one "Status: draft"/, p);
      assert.match(checkCall('Write', { file_path: p, content: DRAFT }, tmp), /only specs with exactly one "Status: draft"/, p);
    }

    assert.match(edit(draft, 'Status: draft', 'Status: approved'), /user's call/);
    assert.match(edit(draft, 'Status: draft', 'status: Implemented'), /user's call/);
    assert.match(edit(draft, 'Status: draft\n', ''), /stay "Status: draft"/);
    assert.match(edit(draft, '# Spec: x', 'Status: **approved**\n# Spec: x'), /exactly one/, 'second Status line via an unrelated edit');
    assert.match(edit(draft, 'Spec ID: SPEC-2026-12-06', 'Spec ID: SPEC-2026-12-06-9'), /does not match the file name/);
    assert.match(
      checkCall(
        'MultiEdit',
        { file_path: draft, edits: [{ old_string: '# Spec: x', new_string: '# Spec: y' }, { old_string: 'Status: draft', new_string: 'Status: approved' }] },
        tmp,
      ),
      /user's call/,
    );
    assert.match(checkCall('MultiEdit', { file_path: draft, edits: [] }, tmp), /missing edits/);
    assert.match(edit(draft, 'not in the file', 'y'), /exactly once/);
    assert.match(edit(draft, 'Spec', 'Spek'), /exactly once/, '"Spec" occurs twice');
    assert.match(edit(draft, 'Spec', 'Spek', { replace_all: true }), /Spec ID/, 'replace_all is simulated too');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('a symlinked folder cannot redirect a write outside the root', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'sc-guard-'));
  try {
    const root = join(tmp, 'repo');
    const elsewhere = join(tmp, 'elsewhere');
    mkdirSync(join(root, 'client'), { recursive: true });
    mkdirSync(elsewhere);
    symlinkSync(elsewhere, join(root, 'client', 'specs'));
    assert.match(checkPath('client/specs/M5-2026-12-06-x.md', root).reason, /symlink/);
    assert.equal(checkPath('server/specs/M5-2026-12-06-x.md', root).reason, undefined, 'new folders resolve via nearest ancestor');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

function run(stdin) {
  return spawnSync(process.execPath, [GUARD], { input: stdin, env: { ...process.env, CLAUDE_PROJECT_DIR: REPO } });
}

test('hook exit codes via stdin', () => {
  const blocked = run(JSON.stringify({ tool_name: 'Write', tool_input: { file_path: 'server/src/app.ts', content: DRAFT } }));
  assert.equal(blocked.status, 2);
  assert.match(blocked.stderr.toString(), /^spec-creator-guard: blocked — /);
  assert.equal(run('not json').status, 2);
  assert.equal(
    run(JSON.stringify({ tool_name: 'Write', tool_input: { file_path: 'specs/M5-2000-01-01-probe.md', content: DRAFT } })).status,
    0,
  );
  assert.equal(
    run(JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: 'client/specs/M4-blast-radius.md', old_string: 'a', new_string: 'b' } }))
      .status,
    2,
  );
  assert.equal(run(JSON.stringify({ tool_name: 'Read', tool_input: { file_path: 'server/.env' } })).status, 0);
});
