// Config invariant for the subagent catalog (.claude/agents/*.md): every agent that
// may not write files (Write + Edit in disallowedTools) but has Bash or Read must run
// readonly-bash-guard on Bash|Read|Grep. Bash without the guard can still write
// (`>`, `rm`, `sed -i`, `node -e`), so "read-only by rule" is not enough.
// Run: node --test '.claude/agents/hooks/*.test.mjs'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const AGENTS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const GUARD = '.claude/agents/hooks/readonly-bash-guard.mjs';

function frontmatter(file) {
  const text = readFileSync(join(AGENTS_DIR, file), 'utf8');
  const m = text.match(/^---\n([\s\S]*?)\n---\n/);
  assert.ok(m, `${file}: no frontmatter`);
  return m[1];
}

function list(fm, key) {
  const m = fm.match(new RegExp(`^${key}:\\s*(.+)$`, 'm'));
  return m ? m[1].split(',').map((s) => s.trim()).filter(Boolean) : [];
}

const agents = readdirSync(AGENTS_DIR).filter((f) => f.endsWith('.md') && f !== 'README.md');

test('catalog is not empty', () => {
  assert.ok(agents.length >= 5, `expected agent files in ${AGENTS_DIR}`);
});

for (const file of agents) {
  const fm = frontmatter(file);
  const tools = list(fm, 'tools');
  const denied = list(fm, 'disallowedTools');
  const readOnly = denied.includes('Write') && denied.includes('Edit');
  if (!readOnly) continue;

  test(`${file}: read-only agent cannot write through Write/Edit/NotebookEdit`, () => {
    for (const t of ['Write', 'Edit', 'NotebookEdit']) {
      assert.ok(denied.includes(t), `${file}: ${t} must be in disallowedTools`);
      assert.ok(!tools.includes(t), `${file}: ${t} must not be in tools`);
    }
  });

  if (tools.includes('Bash')) {
    test(`${file}: read-only agent with Bash runs readonly-bash-guard on Bash|Read|Grep`, () => {
      assert.match(fm, /^hooks:\n\s+PreToolUse:/m, `${file}: no PreToolUse hooks`);
      const matcher = fm.match(/matcher:\s*"([^"]+)"/);
      assert.ok(matcher, `${file}: no hook matcher`);
      for (const t of ['Bash', 'Read', 'Grep']) {
        assert.ok(matcher[1].split('|').includes(t), `${file}: matcher must cover ${t}`);
      }
      assert.ok(fm.includes(GUARD), `${file}: hook must run ${GUARD}`);
    });
  }
}

// Shared skill catalog: implementation-planner may assign only skills the implementer has,
// so the (area, skill) rows of both "## Skill catalog" tables must match (the implementer's
// Workflow rows are its own). In each file the rows marked "preloaded" must equal the
// frontmatter `skills:` list.
function catalog(file) {
  const text = readFileSync(join(AGENTS_DIR, file), 'utf8');
  const section = text.split(/^## Skill catalog\s*$/m)[1];
  assert.ok(section, `${file}: no "## Skill catalog" section`);
  const body = section.split(/^## /m)[0];
  return body
    .split('\n')
    .filter((l) => /^\|\s*(Backend|UI|Shared|Workflow)\s*\|/.test(l))
    .map((l) => {
      const cells = l.split('|').slice(1, -1).map((c) => c.trim());
      return { area: cells[0], skill: cells[1], preloaded: cells[cells.length - 1] === 'preloaded' };
    });
}

function frontmatterSkills(file) {
  const m = frontmatter(file).match(/^skills:\n((?:\s+(?:-.*|#.*)\n?)*)/m);
  return m ? [...m[1].matchAll(/^\s+-\s+(\S+)/gm)].map((x) => x[1]) : [];
}

const PAIR = ({ area, skill }) => `${area}/${skill}`;

test('implementation-planner and implementer share one skill catalog', () => {
  const planner = catalog('implementation-planner.md').map(PAIR).sort();
  const impl = catalog('implementer.md').filter((r) => r.area !== 'Workflow').map(PAIR).sort();
  assert.ok(planner.length >= 5, 'planner catalog looks empty');
  assert.deepEqual(planner, impl);
});

for (const file of ['implementation-planner.md', 'implementer.md']) {
  test(`${file}: catalog rows marked preloaded = frontmatter skills`, () => {
    const preloaded = catalog(file).filter((r) => r.preloaded).map((r) => r.skill).sort();
    assert.deepEqual(preloaded, frontmatterSkills(file).sort());
  });
}

// /sdd pipeline skill: every agent it calls must exist, it stays user-invoked only, and the
// architecture reviewer runs on Sonnet (cost decision 2026-12-06).
test('sdd skill calls only existing agents and is user-invoked only', () => {
  const skill = readFileSync(join(AGENTS_DIR, '..', 'skills', 'sdd', 'SKILL.md'), 'utf8');
  assert.match(skill, /^disable-model-invocation: true$/m, 'sdd must not be model-invocable');
  const names = new Set(agents.map((f) => f.replace(/\.md$/, '')));
  for (const a of ['implementer', 'integration-checker', 'architecture-reviewer', 'security-reviewer', 'test-writer', 'plan-verifier', 'doc-writer']) {
    assert.ok(skill.includes(a), `sdd/SKILL.md must name ${a}`);
    assert.ok(names.has(a), `sdd/SKILL.md calls ${a}, but .claude/agents/${a}.md is missing`);
  }
  for (const manual of ['spec-creator', 'implementation-planner']) {
    assert.ok(!new RegExp(`^\\| ${manual} `, 'm').test(skill), `${manual} is run by hand, not by /sdd`);
  }
});

// Cost tiers (2026-12-06): reviewers + test-writer on Sonnet, checklist agents at effort medium.
const TIERS = {
  'architecture-reviewer.md': { model: 'sonnet', effort: 'medium' },
  'plan-verifier.md': { model: 'sonnet', effort: 'medium' },
  'integration-checker.md': { model: 'haiku', effort: 'medium' },
  'security-reviewer.md': { model: 'sonnet' },
  'test-writer.md': { model: 'sonnet' },
};
for (const [file, want] of Object.entries(TIERS)) {
  test(`${file}: model ${want.model}${want.effort ? `, effort ${want.effort}` : ''}`, () => {
    const fm = frontmatter(file);
    assert.match(fm, new RegExp(`^model: ${want.model}$`, 'm'));
    if (want.effort) assert.match(fm, new RegExp(`^effort: ${want.effort}$`, 'm'));
  });
}
