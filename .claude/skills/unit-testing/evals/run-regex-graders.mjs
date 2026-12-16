#!/usr/bin/env node
// Runs the `type: regex` graders of one case against a run's output dir, using the
// same frontmatter `claude plugin eval` reads (pattern, flags, match, target.path).
// Usage: run-regex-graders.mjs <case-dir> <outputs-dir>   -> JSON on stdout
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const [caseDir, outDir] = process.argv.slice(2);
if (!caseDir || !outDir) {
  console.error('usage: run-regex-graders.mjs <case-dir> <outputs-dir>');
  process.exit(2);
}

function parse(file) {
  const text = readFileSync(file, 'utf8');
  const m = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!m) return null;
  const fm = {};
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^\s*([a-z_]+):\s*(.*)$/);
    if (!kv) continue;
    let v = kv[2].trim();
    if (v.startsWith("'") && v.endsWith("'")) v = v.slice(1, -1).replace(/''/g, "'");
    fm[kv[1]] = v;
  }
  return { fm, body: m[2].trim() };
}

function count(re, s) {
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  return [...s.matchAll(g)].length;
}

const results = [];
for (const name of readdirSync(join(caseDir, 'graders')).sort()) {
  const g = parse(join(caseDir, 'graders', name));
  if (!g || g.fm.type !== 'regex') continue;
  const target = join(outDir, g.fm.path);
  if (!existsSync(target)) {
    results.push({ grader: name, text: g.body, passed: false, evidence: `${g.fm.path} not found` });
    continue;
  }
  const content = readFileSync(target, 'utf8');
  const re = new RegExp(g.fm.pattern, g.fm.flags ?? '');
  const n = count(re, content);
  const match = g.fm.match ?? 'contains';
  const passed =
    match === 'contains' ? n > 0 : match === 'not_contains' ? n === 0 : n === Number(match.split(':')[1]);
  let evidence = `${match}: ${n} match(es) in ${g.fm.path}`;
  if (match === 'not_contains' && n > 0) {
    const g2 = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    const lines = [...content.matchAll(g2)].map((x) => {
      const end = x.index + x[0].length;
      return content.slice(0, end).split('\n').length;
    });
    evidence += ` at line(s) ${lines.join(', ')}`;
  }
  results.push({ grader: name, text: g.body, passed, evidence });
}
console.log(JSON.stringify(results, null, 2));
