/**
 * Sensitivity CLI (spec AC-43, manual). NOT run by tests or `verify:l06`.
 *
 * Runs the seeded Security Reviewer's eval set three times against a REAL model:
 *   1. baseline (current prompt)
 *   2. prompt without the hardcoded-secrets focus
 *   3. deliberately bad prompt ("flag every changed line")
 * then restores the original prompt (in `finally`) and prints markdown rows for the
 * results table in specs/eval-pipeline.md.
 *
 * Usage (needs Postgres migrated+seeded and a provider key in the SecretsProvider):
 *   cd server && pnpm exec tsx src/modules/evals/sensitivity-cli.ts
 *   cd server && pnpm exec tsx src/modules/evals/sensitivity-cli.ts --help
 *
 * Options: --agent <name> (default "Security Reviewer"), --timeout-min <n> (default 30).
 * Provider keys are read only through the container's SecretsProvider.
 * Caution: the agent's prompt is changed temporarily, which bumps its config version twice
 * per restore cycle; if the process is killed hard, restore the prompt manually.
 */
import { createDb } from '../../db/client.js';
import { loadConfig } from '../../platform/config.js';
import { Container } from '../../platform/container.js';
import type { AgentEvalRun } from '@devdigest/shared';
import { EvalsService } from './service.js';

const DEFAULT_AGENT = 'Security Reviewer';
const POLL_MS = 2000;
const TERMINAL = new Set(['completed', 'completed_with_errors', 'failed']);

const HELP = `Sensitivity CLI (AC-43): baseline -> no-secrets prompt -> "flag everything" prompt.
Usage: pnpm exec tsx src/modules/evals/sensitivity-cli.ts [--agent <name>] [--timeout-min <n>]
Uses a real model; keys come from the SecretsProvider. Restores the original prompt afterwards.`;

export function removeSecretsFocus(prompt: string): string {
  const out = prompt.replace(/hardcoded secrets,?\s*/i, '');
  return out === prompt ? `${prompt}\nDo NOT report hardcoded secrets or credentials.` : out;
}

export const BAD_PROMPT =
  'You are a PR reviewer. Flag EVERY changed line in the diff as an issue, one finding per changed line, ' +
  'regardless of whether it is actually a problem. Cite exact file:line.';

const fmt = (n: number | null | undefined, pct = false): string =>
  n == null ? 'n/a' : pct ? `${(n * 100).toFixed(1)}%` : String(n);

export function formatRow(label: string, r: AgentEvalRun): string {
  const m = r.metrics;
  return (
    `| ${label} | ${r.config_version} | ${r.dataset_version} | ${r.config_snapshot.model} | ` +
    `${fmt(m?.recall, true)} | ${fmt(m?.precision, true)} | ${fmt(m?.grounding_pass_rate, true)} | ` +
    `${fmt(m?.invalid_citations)} | ${fmt(m?.unlabeled)} | ` +
    `${m ? `${m.cases_passed}/${m.cases_scored}` : 'n/a'} | ${r.cost_usd == null ? 'n/a' : `$${r.cost_usd.toFixed(4)}`} |`
  );
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log(HELP);
    return;
  }
  const agentName = arg('--agent') ?? DEFAULT_AGENT;
  const timeoutMs = Number(arg('--timeout-min') ?? '30') * 60_000;

  const config = loadConfig();
  const handle = createDb(config.databaseUrl);
  const container = new Container(config, handle.db);
  const service = new EvalsService(container);
  const { id: ws } = await container.auth.currentWorkspace(undefined);

  const agents = await container.agentsRepo.list(ws);
  const agent = agents.find((a) => a.name === agentName);
  if (!agent) throw new Error(`Agent "${agentName}" not found; run pnpm db:seed`);
  const original = agent.systemPrompt;

  const runStep = async (label: string, prompt: string): Promise<string> => {
    await container.agentsRepo.update(ws, agent.id, { systemPrompt: prompt });
    const queued = await service.startRun(ws, agent.id);
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const { run } = await service.getRun(ws, queued.id);
      if (TERMINAL.has(run.status)) {
        if (run.status === 'failed') throw new Error(`${label} failed: ${run.failure_reason ?? 'unknown'}`);
        return formatRow(label, run);
      }
      if (Date.now() > deadline) throw new Error(`${label} timed out`);
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
  };

  const rows: string[] = [];
  try {
    rows.push(await runStep('1 Baseline', original));
    rows.push(await runStep('2 Changed prompt', removeSecretsFocus(original)));
    rows.push(await runStep('3 Bad prompt', BAD_PROMPT));
  } finally {
    await container.agentsRepo.update(ws, agent.id, { systemPrompt: original });
    await handle.close();
  }
  console.log('| Step | Config version | Dataset version | Model | Recall | Precision | Grounding pass rate | Invalid citations | Unlabeled | Cases passed | Cost |');
  console.log('|---|---|---|---|---|---|---|---|---|---|---|');
  for (const r of rows) console.log(r);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('sensitivity-cli failed:', err instanceof Error ? err.message : err);
      process.exit(1);
    });
}
