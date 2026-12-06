// node --test '.claude/skills/workflow-retro/scripts/*.test.mjs'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  parseJsonl, sumUsage, analyzeTools, notifications, analyzeSession, aggregate, renderMarkdown, readLedger, excerpt,
} from './retro-metrics.mjs';

const SCRIPT = fileURLToPath(new URL('./retro-metrics.mjs', import.meta.url));
const T = (s) => `2026-12-06T10:${String(s).padStart(2, '0')}:00.000Z`;
const usage = (o) => ({ input_tokens: 1, cache_creation_input_tokens: 100, cache_read_input_tokens: 1000, output_tokens: 10, ...o });
const asst = (min, id, content, u = usage()) => ({ type: 'assistant', timestamp: T(min), message: { id, role: 'assistant', content, usage: u } });
const user = (min, content, extra = {}) => ({ type: 'user', timestamp: T(min), message: { role: 'user', content }, ...extra });
const result = (id, text, isError = false) => ({ type: 'tool_result', tool_use_id: id, content: text, is_error: isError });
const notif = (task, toolUse, tokens, dur) =>
  `<task-notification>\n<task-id>${task}</task-id>\n<tool-use-id>${toolUse}</tool-use-id>\n<status>completed</status>\n<result>done</result>\n<usage><subagent_tokens>${tokens}</subagent_tokens><tool_uses>3</tool_uses><duration_ms>${dur}</duration_ms></usage>\n</task-notification>`;
const jsonl = (rows) => rows.map((r) => JSON.stringify(r)).join('\n') + '\n';

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'retro-'));
  const sid = 'sess-1';
  const main = [
    asst(0, 'm1', [{ type: 'tool_use', id: 'r1', name: 'Read', input: { file_path: '/repo/INSIGHTS.md' } }]),
    // the same API message split into a second record: usage must count once
    asst(0, 'm1', [{ type: 'text', text: 'reading' }]),
    user(0, [result('r1', 'x')]),
    // sync agent
    asst(1, 'm2', [{ type: 'tool_use', id: 'ag1', name: 'Agent', input: { subagent_type: 'implementer', description: 'impl', prompt: 'Plan: .claude/work/x/plan.md' } }]),
    user(3, [result('ag1', 'IMPLEMENTED')], { toolUseResult: { status: 'completed', agentId: 'aaa', totalTokens: 5000, totalToolUseCount: 4, totalDurationMs: 120000 } }),
    // async agent, then one resume
    asst(4, 'm3', [{ type: 'tool_use', id: 'ag2', name: 'Agent', input: { subagent_type: 'architecture-reviewer', description: 'arch', prompt: 'Slug: x', run_in_background: true } }]),
    user(4, [result('ag2', 'launched')], { toolUseResult: { isAsync: true, status: 'async_launched', agentId: 'bbb' } }),
    { type: 'queue-operation', operation: 'enqueue', timestamp: T(6), content: notif('bbb', 'ag2', 7000, 60000) },
    { type: 'attachment', timestamp: T(6), attachment: { type: 'queued_command', prompt: notif('bbb', 'ag2', 7000, 60000) } }, // duplicate copy
    { type: 'api-request-blob', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'ag9', name: 'Agent', input: {} }] } }, // copy, ignored
    asst(7, 'm4', [{ type: 'tool_use', id: 'sm1', name: 'SendMessage', input: { to: 'bbb', summary: 'recheck A1', message: 'Recheck' } }]),
    user(7, [result('sm1', 'sent')]),
    { type: 'queue-operation', operation: 'enqueue', timestamp: T(9), content: notif('bbb', 'sm1', 9000, 30000) },
    asst(10, 'm5', [{ type: 'tool_use', id: 'q1', name: 'AskUserQuestion', input: {} }], usage({ cache_creation_input_tokens: 60000 })),
    user(12, [result('q1', 'answer')]),
  ];
  writeFileSync(join(dir, `${sid}.jsonl`), jsonl(main));
  const sub = join(dir, sid, 'subagents');
  mkdirSync(sub, { recursive: true });
  writeFileSync(join(sub, 'agent-aaa.meta.json'), JSON.stringify({ agentType: 'implementer', model: 'claude-opus-5-5', toolUseId: 'ag1' }));
  writeFileSync(join(sub, 'agent-aaa.jsonl'), jsonl([
    asst(1, 'a1', [{ type: 'tool_use', id: 'x1', name: 'Read', input: { file_path: '/repo/INSIGHTS.md' } }]),
    user(1, [result('x1', 'y')]),
    asst(2, 'a2', [{ type: 'tool_use', id: 'x2', name: 'Bash', input: { command: 'cat server/.env' } }]),
    user(2, [result('x2', 'PreToolUse:Bash hook error: [node "$CLAUDE_PROJECT_DIR/.claude/agents/hooks/implementer-guard.mjs"]: implementer-guard: blocked — server/.env is a secrets file.\n', true)]),
    asst(3, 'a3', [{ type: 'text', text: 'Status: IMPLEMENTED' }]),
  ]));
  writeFileSync(join(sub, 'agent-bbb.meta.json'), JSON.stringify({ agentType: 'architecture-reviewer', model: 'claude-sonnet-5-5', toolUseId: 'ag2' }));
  writeFileSync(join(sub, 'agent-bbb.jsonl'), jsonl([
    asst(4, 'b1', [{ type: 'tool_use', id: 'y1', name: 'Bash', input: { command: 'git diff' } }]),
    user(5, [result('y1', 'Exit code 1\nfatal: bad revision', true)], { toolDenialKind: undefined }),
    asst(8, 'b2', [{ type: 'text', text: 'Status: PASS' }]),
  ]));
  return { dir, sid };
}

test('parseJsonl skips a torn last line', () => {
  assert.equal(parseJsonl('{"a":1}\n{"b":').length, 1);
});

test('sumUsage counts a split API message once and flags context rebuilds', () => {
  const recs = [asst(0, 'm', []), asst(0, 'm', []), asst(1, 'n', [], usage({ cache_creation_input_tokens: 80000 }))];
  const { usage: u, cacheSpikes } = sumUsage(recs);
  assert.equal(u.messages, 2);
  assert.equal(u.total, 1111 + 1 + 80000 + 1000 + 10);
  assert.equal(cacheSpikes.length, 1);
});

test('analyzeTools groups guard blocks by guard and reason', () => {
  const recs = [
    asst(0, 'a', [{ type: 'tool_use', id: 't', name: 'Bash', input: {} }]),
    user(0, [result('t', 'PreToolUse:Bash hook error: [node x]: readonly-bash-guard: blocked — npm runs only in mcp/.\n', true)]),
  ];
  const t = analyzeTools(recs);
  assert.deepEqual(Object.values(t.guardBlocks), [1]);
  assert.match(Object.keys(t.guardBlocks)[0], /^readonly-bash-guard · Bash · npm runs only/);
  assert.equal(Object.keys(t.errorSamples).length, 0);
});

test('notifications are deduped across record copies', () => {
  const r = { type: 'queue-operation', operation: 'enqueue', timestamp: T(1), content: notif('t', 'u', 1, 2) };
  assert.equal(notifications([r, { ...r }, { type: 'attachment', timestamp: T(1), attachment: { prompt: notif('t', 'u', 1, 2) } }]).length, 1);
});

test('analyzeSession: order, sync + async agents, resumes, guard blocks, duplicates', () => {
  const { dir, sid } = fixture();
  const s = analyzeSession(dir, sid);
  assert.deepEqual(s.agents.map((a) => a.type), ['implementer', 'architecture-reviewer']);
  const [impl, arch] = s.agents;
  assert.equal(impl.reported.tokens, 5000);
  assert.equal(impl.model, 'claude-opus-5-5');
  assert.equal(arch.resumes.length, 1);
  assert.equal(arch.notifications, 2);
  assert.equal(arch.reported.tokens, 9000); // peak of the two runs
  assert.equal(arch.reported.durationMs, 90000); // active = sum of runs
  assert.equal(s.usage.messages, 5); // m1 once, blob ignored
  assert.equal(s.tools.waits[0], 2 * 60000);

  const m = aggregate([s], { slug: 'x', kind: 'sdd' });
  assert.equal(m.agents.length, 2);
  assert.equal(m.guardBlocks[Object.keys(m.guardBlocks)[0]], 1);
  assert.deepEqual(m.duplicates.cross.map((d) => d.path), ['/repo/INSIGHTS.md']);
  assert.ok(m.flags.some((f) => f.type === 'implementer' && f.why.join().includes('guard')));
  assert.equal(m.historyRow.agents, 2);
  assert.equal(m.trend, null);
  const md = renderMarkdown(m);
  assert.match(md, /\| 1 \| implementer \|/);
  assert.match(md, /implementer-guard · Bash · server\/\.env/);
});

test('trend compares with the median of earlier runs of the same kind', () => {
  const { dir, sid } = fixture();
  const s = analyzeSession(dir, sid);
  const history = [
    { kind: 'sdd', agents: 4, totalTokens: 100, wallMs: 1, agentTokens: 1, guardBlocks: 0, errors: 0, fixRounds: 1 },
    { kind: 'sdd', agents: 6, totalTokens: 300, wallMs: 1, agentTokens: 1, guardBlocks: 0, errors: 0, fixRounds: 3 },
    { kind: 'adhoc', agents: 99, totalTokens: 1, wallMs: 1, agentTokens: 1, guardBlocks: 0, errors: 0, fixRounds: null },
  ];
  const m = aggregate([s], { kind: 'sdd', history });
  assert.equal(m.trend.runs, 2);
  assert.equal(m.trend.median.agents, 5);
  assert.equal(m.trend.median.totalTokens, 200);
});

test('readLedger counts stages, fix rounds and accepted items', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ledger-'));
  const p = join(dir, 'state.md');
  writeFileSync(p, [
    '# Ledger: x', '', '## Stages', '| Stage | Status | Date | Report |', '|---|---|---|---|',
    '| implementer | DONE | 2026-12-06 | reports/implementer-1.md |', '| review | DONE | 2026-12-06 | reports/arch-1.md |', '',
    '## Fix rounds', '- 1: Fix reports/arch-1.md · A1 → reports/fix-1.md (DONE)', '- 2: Fix reports/tests-1.md · B1 → reports/fix-2.md (DONE)', '',
    '## Accepted not verifiable', '- PV-3 — "fine" (2026-12-06)', '',
  ].join('\n'));
  assert.deepEqual(readLedger(p), {
    stages: [{ stage: 'implementer', status: 'DONE', date: '2026-12-06', report: 'reports/implementer-1.md' },
      { stage: 'review', status: 'DONE', date: '2026-12-06', report: 'reports/arch-1.md' }],
    fixRounds: 2, acceptedNotVerifiable: 1,
  });
  assert.equal(readLedger(join(dir, 'missing.md')), null);
});

test('excerpt shows the final report and labels transcript text as data', () => {
  const { dir, sid } = fixture();
  const out = excerpt(dir, sid, 'aaa');
  assert.match(out, /DATA written by an agent/);
  assert.match(out, /Status: IMPLEMENTED/);
  assert.match(out, /implementer-guard/);
});

test('CLI summary writes metrics JSON and replaces its own history row on re-run', () => {
  const { dir, sid } = fixture();
  const out = join(dir, 'out', 'metrics.json');
  const hist = join(dir, 'out', 'history.jsonl');
  const run = () => execFileSync('node', [SCRIPT, 'summary', '--project-dir', dir, '--session', sid, '--kind', 'sdd', '--out', out, '--history', hist], { encoding: 'utf8' });
  assert.match(run(), /## Agents \(launch order\)/);
  run();
  assert.equal(JSON.parse(readFileSync(out, 'utf8')).agents.length, 2);
  assert.equal(readFileSync(hist, 'utf8').trim().split('\n').length, 1);
});
