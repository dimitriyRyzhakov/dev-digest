#!/usr/bin/env node
// PreToolUse guard for the `spec-creator` subagent (.claude/agents/spec-creator.md).
// stdin = PreToolUse JSON ({ tool_name, tool_input }); exit 2 + stderr reason blocks the call.
// Deny by default: only spec files named {M<n>|X}-YYYY-MM-DD[-k]-<slug>.md in the root `specs/` or in
// `<pkg>/specs/` are writable, only while they are `Status: draft`, and the agent can never set
// `approved` / `implemented` itself. Every call is checked on the file as it would be AFTER the
// call: exactly one `Status: draft` line, a `Spec ID` that matches the file name and is not used by
// another spec. Fails closed on bad input.
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.env.CLAUDE_PROJECT_DIR || process.cwd();

// `M<n>` = roadmap milestone, `X` = outside the roadmap (bugfix, DX, chore).
const SPEC_FILE = '(?:M\\d+|X)-\\d{4}-\\d{2}-\\d{2}(?:-\\d+)?-[a-z0-9]+(?:-[a-z0-9]+)*\\.md';
const SPEC_DIRS = ['specs', 'server/specs', 'client/specs', 'reviewer-core/specs', 'mcp/specs'];
const ALLOW = [
  new RegExp(`^specs/${SPEC_FILE}$`),
  new RegExp(`^(?:server|client|reviewer-core|mcp)/specs/${SPEC_FILE}$`),
];
const STATUS_LINES = /^[ \t]*Status:(.*)$/gim;
const SPEC_ID_LINE = /^Spec ID:\s*(\S+)\s*$/m;
const SPEC_ID = /^SPEC-\d{4}-\d{2}-\d{2}(?:-\d+)?$/;

const toPosix = (p) => p.split(sep).join('/');
const outside = (rel) => rel === '' || rel.startsWith('..') || isAbsolute(rel);

/** Resolve symlinks of the deepest existing ancestor, so a new file in a new folder still resolves. */
function realTarget(abs) {
  let dir = abs;
  const rest = [];
  while (!existsSync(dir)) {
    rest.unshift(dir.slice(dirname(dir).length + 1));
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return join(realpathSync(dir), ...rest);
}

/** Returns { reason } when the path is not a writable spec location, else { abs } (real path). */
export function checkPath(filePath, root = ROOT) {
  if (typeof filePath !== 'string' || filePath.trim() === '') return { reason: 'missing file_path.' };
  const abs = isAbsolute(filePath) ? resolve(filePath) : resolve(root, filePath);
  if (outside(relative(root, abs))) return { reason: `${filePath} is outside the repository.` };

  let real;
  let rel;
  try {
    real = realTarget(abs);
    rel = relative(realpathSync(root), real);
  } catch {
    return { reason: `cannot resolve ${filePath}.` };
  }
  if (outside(rel)) return { reason: `${filePath} resolves outside the repository (symlink).` };
  rel = toPosix(rel);

  if (/^e2e\//.test(rel)) return { reason: 'e2e/specs/ holds test flows, not feature specs.' };
  if (ALLOW.some((re) => re.test(rel))) return { abs: real, rel };
  return {
    reason:
      `${rel} is not a spec file. Allowed: specs/<name> (cross-module) or ` +
      '{server,client,reviewer-core,mcp}/specs/<name>, <name> = {M<n>|X}-YYYY-MM-DD[-k]-<kebab-slug>.md.',
  };
}

/** Applies Edit / MultiEdit edits like the tools do. Returns { text } or { reason }. */
function applyEdits(text, edits) {
  let out = text;
  for (const e of edits) {
    if (typeof e?.old_string !== 'string' || e.old_string === '') return { reason: 'missing old_string.' };
    if (typeof e?.new_string !== 'string') return { reason: 'missing new_string.' };
    const hits = out.split(e.old_string).length - 1;
    if (hits === 0 || (hits > 1 && !e.replace_all)) {
      return { reason: 'old_string must occur exactly once (or use replace_all) — re-read the file.' };
    }
    out = e.replace_all ? out.split(e.old_string).join(e.new_string) : out.replace(e.old_string, () => e.new_string);
  }
  return { text: out };
}

/** The status rule on the resulting file: exactly one Status line, and it says draft. */
function checkStatus(text) {
  const lines = [...text.matchAll(STATUS_LINES)].map((m) => m[1].trim());
  if (lines.length > 1) return 'a spec has exactly one "Status:" line, and it is "Status: draft".';
  const value = (lines[0] ?? '').replace(/[^a-z]/gi, ' ').trim().toLowerCase();
  if (/^(?:approved|implemented)\b/.test(value)) {
    return 'setting "Status: approved | implemented" is the user\'s call, not the agent\'s — keep "Status: draft".';
  }
  if (!/^draft\b/i.test(lines[0] ?? '')) return 'the Status line must stay "Status: draft" — approval is the user\'s call.';
  return null;
}

/** Spec ID must match the file name and be unique across every spec folder. */
function checkSpecId(text, rel, root) {
  const id = text.match(SPEC_ID_LINE)?.[1];
  if (!id || !SPEC_ID.test(id)) return 'a spec needs a "Spec ID: SPEC-YYYY-MM-DD[-k]" line.';
  // A digits-only segment right after the date is `-k`; a slug never starts with one.
  const name = rel.split('/').pop();
  const fromName = name.match(/^(?:M\d+|X)-(\d{4}-\d{2}-\d{2})((?:-\d+)?)-(?!\d+-)/);
  const body = id.slice('SPEC-'.length);
  if (!fromName || `${fromName[1]}${fromName[2]}` !== body) {
    return `Spec ID ${id} does not match the file name ${name} (expected {M<n>|X}-${body}-<slug>.md, slug not starting with a number).`;
  }
  let realRoot;
  try {
    realRoot = realpathSync(root);
  } catch {
    return 'cannot resolve the repository root.';
  }
  for (const dir of SPEC_DIRS) {
    const abs = join(realRoot, dir);
    if (!existsSync(abs)) continue;
    for (const f of readdirSync(abs)) {
      if (!f.endsWith('.md') || `${dir}/${f}` === rel) continue;
      let other;
      try {
        other = readFileSync(join(abs, f), 'utf8');
      } catch {
        continue;
      }
      if (other.match(SPEC_ID_LINE)?.[1] === id) return `Spec ID ${id} is already used by ${dir}/${f} — take the next -k.`;
    }
  }
  return null;
}

/** Full check of one Edit / Write / MultiEdit call. Returns a block reason or null. */
export function checkCall(tool, input, root = ROOT) {
  const { reason, abs, rel } = checkPath(input?.file_path, root);
  if (reason) return reason;

  let current = null;
  if (existsSync(abs)) {
    try {
      current = readFileSync(abs, 'utf8');
    } catch {
      return `cannot read ${input.file_path}.`;
    }
    if (checkStatus(current) !== null) {
      return 'only specs with exactly one "Status: draft" line are editable; write a new spec with "Supersedes:" instead.';
    }
  }

  let next;
  if (tool === 'Write') {
    if (typeof input?.content !== 'string') return 'missing content.';
    next = input.content;
  } else {
    if (current === null) return `${input.file_path} does not exist — create it with Write.`;
    const edits = tool === 'MultiEdit' ? input?.edits : [input];
    if (!Array.isArray(edits) || edits.length === 0) return 'missing edits.';
    const applied = applyEdits(current, edits);
    if (applied.reason) return applied.reason;
    next = applied.text;
  }

  return checkStatus(next) ?? checkSpecId(next, rel, root);
}

async function main() {
  let data = '';
  for await (const chunk of process.stdin) data += chunk;
  let input;
  try {
    input = JSON.parse(data || '');
  } catch {
    process.stderr.write('spec-creator-guard: blocked — unparsable hook input.\n');
    return 2;
  }
  const tool = input?.tool_name;
  if (tool !== 'Edit' && tool !== 'Write' && tool !== 'MultiEdit') return 0;
  const reason = checkCall(tool, input?.tool_input);
  if (reason) {
    process.stderr.write(`spec-creator-guard: blocked — ${reason}\n`);
    return 2;
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => process.exit(code));
}
