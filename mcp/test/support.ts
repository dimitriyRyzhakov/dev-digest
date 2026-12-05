import type {
  Agent,
  BlastRadius,
  ConventionCandidate,
  ConventionList,
  FindingRecord,
  PrRef,
  Repo,
  ReviewRunResponse,
  RunResult,
  RunSummary,
} from '@devdigest/shared';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { ActiveRun, DevDigestApi, PollResult } from '../src/api/ports.js';
import type { McpConfig } from '../src/config.js';
import { createServer } from '../src/server.js';
import type { Clock } from '../src/tools/_tool.js';

/** Shared fixtures + an in-memory `DevDigestApi` for MCP-level tests. */

export const REPO_ID = '0a0a0a0a-0000-4000-8000-000000000001';
export const PR_ID = '0b0b0b0b-0000-4000-8000-000000000002';
export const AGENT_ID = '0c0c0c0c-0000-4000-8000-000000000003';
export const RUN_ID = '0d0d0d0d-0000-4000-8000-000000000004';

export function agent(over: Partial<Agent> = {}): Agent {
  return {
    id: AGENT_ID,
    name: 'Security',
    description: 'Finds security bugs.',
    provider: 'openrouter',
    model: 'deepseek/v4',
    system_prompt: 'SECRET SYSTEM PROMPT',
    enabled: true,
    version: 1,
    strategy: 'single-pass',
    ci_fail_on: 'critical',
    repo_intel: true,
    ...over,
  };
}

export function repo(over: Partial<Repo> = {}): Repo {
  return {
    id: REPO_ID,
    workspace_id: 'w1',
    owner: 'acme',
    name: 'web',
    full_name: 'acme/web',
    default_branch: 'main',
    clone_path: null,
    last_polled_at: null,
    created_by: null,
    ...over,
  };
}

export const prRef: PrRef = { repo_id: REPO_ID, pr_id: PR_ID, number: 12, title: 'Add payments', head_sha: 'abc', status: 'open' };

export function finding(over: Partial<FindingRecord> = {}): FindingRecord {
  return {
    id: 'f1',
    review_id: 'rev1',
    severity: 'CRITICAL',
    category: 'security',
    title: 'Hardcoded Stripe secret key',
    file: 'src/config.ts',
    start_line: 11,
    end_line: 11,
    rationale: 'A live Stripe key is committed in source. Rotate it.',
    suggestion: 'Read it from env.',
    confidence: 0.9,
    accepted_at: null,
    dismissed_at: null,
    ...over,
  };
}

export function runSummary(over: Partial<RunSummary> = {}): RunSummary {
  return {
    run_id: RUN_ID,
    agent_id: AGENT_ID,
    agent_name: 'Security',
    provider: 'openrouter',
    model: 'deepseek/v4',
    status: 'done',
    error: null,
    duration_ms: 1000,
    tokens_in: 10,
    tokens_out: 10,
    cost_usd: 0.01,
    findings_count: 1,
    grounding: null,
    ran_at: '2026-12-02T10:00:00.000Z',
    score: 42,
    blockers: 1,
    ...over,
  };
}

export function doneResult(findings: FindingRecord[] = [finding()], over: Partial<RunSummary> = {}): RunResult {
  const run = runSummary(over);
  return {
    run,
    review: {
      id: 'rev1',
      pr_id: PR_ID,
      agent_id: run.agent_id,
      run_id: run.run_id,
      agent_name: run.agent_name,
      kind: 'review',
      verdict: 'request_changes',
      summary: 'Leaks a secret.',
      score: 42,
      model: 'deepseek/v4',
      grounding: null,
      created_at: '2026-12-02T10:00:00.000Z',
      findings,
    },
  };
}

export function runningResult(over: Partial<RunSummary> = {}): RunResult {
  return { run: runSummary({ status: 'running', score: null, blockers: null, ...over }), review: null };
}

export function convention(over: Partial<ConventionCandidate> = {}): ConventionCandidate {
  return {
    id: 'c1',
    rule: 'Use the logger, never console.log.',
    evidence_path: 'src/log.ts',
    evidence_snippet: 'logger.info(...)',
    evidence_start_line: 3,
    evidence_end_line: 5,
    confidence: 0.8,
    category: 'logging',
    accepted: true,
    status: 'accepted',
    created_at: '2026-12-02T10:00:00.000Z',
    ...over,
  };
}

/** Impact map of PR #12: one symbol with two callers + an endpoint, one changed symbol without callers. */
export function blast(over: Partial<BlastRadius> = {}): BlastRadius {
  return {
    changed_symbols: [
      { name: 'chargeCard', file: 'src/payments/charge.ts', kind: 'function' },
      { name: 'formatAmount', file: 'src/payments/format.ts', kind: 'function' },
    ],
    downstream: [
      {
        symbol: 'chargeCard',
        callers: [
          { name: 'checkoutHandler', file: 'src/api/checkout.ts', line: 42 },
          { name: 'retryJob', file: 'src/jobs/retry.ts', line: 7 },
        ],
        endpoints_affected: ['POST /checkout'],
        crons_affected: ['retry-payments'],
      },
    ],
    summary: '2 changed symbols, 2 callers, 1 endpoints, 1 cron affected.',
    degraded: false,
    ...over,
  };
}

type Impl<K extends keyof DevDigestApi> = DevDigestApi[K];

/** Fake API: every method has a happy default; tests override single methods and read `calls`. */
export class FakeApi implements DevDigestApi {
  calls: string[] = [];
  agents: Agent[] = [agent()];
  repos: Repo[] = [repo()];
  runs: RunSummary[] = [runSummary()];
  active: ActiveRun[] = [];
  conventions: ConventionCandidate[] = [convention()];
  /** Results returned by successive getRun calls; the last one repeats. */
  runResults: RunResult[] = [doneResult()];

  resolveImpl: Impl<'resolvePr'> = async () => prRef;
  blastImpl: Impl<'getBlast'> = async () => blast();
  pollImpl: Impl<'pollRepo'> = async () => ({ synced: 1 });
  startImpl: Impl<'startReview'> = async (): Promise<ReviewRunResponse> => ({
    pr_id: PR_ID,
    runs: [{ run_id: RUN_ID, agent_id: AGENT_ID, agent_name: 'Security' }],
    reviews: [],
  });

  async health() {
    this.calls.push('health');
    return { status: 'ok' };
  }
  async listAgents() {
    this.calls.push('listAgents');
    return this.agents;
  }
  async listRepos() {
    this.calls.push('listRepos');
    return this.repos;
  }
  async resolvePr(repoName: string, number: number, signal?: AbortSignal) {
    this.calls.push(`resolvePr ${repoName} ${number}`);
    return this.resolveImpl(repoName, number, signal);
  }
  async pollRepo(repoId: string, signal?: AbortSignal): Promise<PollResult> {
    this.calls.push(`pollRepo ${repoId}`);
    return this.pollImpl(repoId, signal);
  }
  async startReview(prId: string, agentId: string, signal?: AbortSignal) {
    this.calls.push(`startReview ${prId} ${agentId}`);
    return this.startImpl(prId, agentId, signal);
  }
  async activeRuns(prId: string) {
    this.calls.push(`activeRuns ${prId}`);
    return this.active;
  }
  async listRuns(prId: string) {
    this.calls.push(`listRuns ${prId}`);
    return this.runs;
  }
  async getRun(runId: string) {
    this.calls.push(`getRun ${runId}`);
    const next = this.runResults.length > 1 ? this.runResults.shift() : this.runResults[0];
    if (!next) throw new Error('no run result configured');
    return next;
  }
  async listConventions(repoId: string): Promise<ConventionList> {
    this.calls.push(`listConventions ${repoId}`);
    return { candidates: this.conventions, last_scan_at: null };
  }
  async getBlast(prId: string, signal?: AbortSignal): Promise<BlastRadius> {
    this.calls.push(`getBlast ${prId}`);
    return this.blastImpl(prId, signal);
  }
}

export const testConfig = (over: Partial<McpConfig> = {}): McpConfig => ({
  apiUrl: 'http://127.0.0.1:3001',
  waitMs: 10_000,
  pollMs: 2_000,
  structured: false,
  ...over,
});

/** Fake time: every `sleep` advances `now`; nothing really waits. */
export function fakeClock(): Clock {
  let t = 0;
  return {
    now: () => t,
    sleep: async (ms: number) => {
      t += ms;
    },
  };
}

/** createServer + SDK Client over a linked in-memory transport pair. */
export async function connect(api: DevDigestApi, config: McpConfig = testConfig()): Promise<Client> {
  const server = createServer({ api, config, clock: fakeClock() });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

/** Text of a tool result (all text blocks joined). */
export function textOf(result: unknown): string {
  const content = (result as { content?: Array<{ type: string; text?: string }> }).content ?? [];
  return content
    .filter((c) => c.type === 'text')
    .map((c) => c.text ?? '')
    .join('\n');
}
