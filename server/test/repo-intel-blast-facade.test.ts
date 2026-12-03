import { describe, it, expect } from 'vitest';
import { RepoIntelService } from '../src/modules/repo-intel/service.js';
import { blastReason, capCallersPerSymbol } from '../src/modules/repo-intel/domain.js';
import type {
  FullSymbolRow,
  IndexerFileFactsRow,
  ResolvedCallerRow,
} from '../src/modules/repo-intel/repository.js';
import type { BlastCallerRow, IndexState } from '../src/modules/repo-intel/types.js';
import { MAX_CALLERS_PER_SYMBOL } from '../src/modules/repo-intel/constants.js';

/**
 * M4 — repo-intel facade fixes for blast: honest reason per index state,
 * per-symbol caller cap, no self-callers, `viaFile` disambiguation, and
 * `factsByFile` limited to the capped caller files. Hermetic: the service's
 * `repo` is patched (same approach as repo-intel-facade-degraded.test.ts).
 */

function state(
  status: IndexState['status'],
  degradedReason?: IndexState['degradedReason'],
): IndexState {
  return {
    repoId: 'r1',
    status,
    filesIndexed: 1,
    filesSkipped: 0,
    durationMs: 1,
    lastIndexedSha: 'sha',
    indexerVersion: 2,
    updatedAt: new Date(0),
    degraded: status === 'degraded' || status === 'failed' ? true : undefined,
    degradedReason,
  };
}

function sym(path: string, name: string, line = 1): FullSymbolRow {
  return { path, name, kind: 'function', line, endLine: line + 5, exported: true, signature: null };
}

interface FakeRepo {
  state: IndexState | null;
  symbols: FullSymbolRow[];
  callers: ResolvedCallerRow[];
  facts: IndexerFileFactsRow[];
  factsRequested?: string[];
}

function buildService(opts: { flag: boolean; repo: FakeRepo }): RepoIntelService {
  const container = {
    config: { repoIntelEnabled: opts.flag },
    db: {} as never,
    codeIndex: {
      symbols: async () => [],
      references: async () => [],
    } as never,
  } as never;
  const svc = new RepoIntelService(container);
  const r = opts.repo;
  (svc as unknown as { repo: Record<string, unknown> }).repo = {
    getRepoBasics: async () => null,
    tryGetIndexState: async () => r.state,
    getSymbolRows: async (_repoId: string, paths: string[]) =>
      r.symbols.filter((s) => paths.includes(s.path)),
    getResolvedCallers: async () => r.callers,
    getFileFacts: async (_repoId: string, files: string[]) => {
      r.factsRequested = files;
      return r.facts.filter((f) => files.includes(f.filePath));
    },
  };
  return svc;
}

function emptyRepo(s: IndexState | null): FakeRepo {
  return { state: s, symbols: [], callers: [], facts: [] };
}

describe('blastReason — honest reason per index status', () => {
  it('maps each state to a source and reason', () => {
    expect(blastReason(false, state('full'))).toEqual({ source: 'ripgrep', reason: 'flag_off' });
    expect(blastReason(true, state('full'))).toEqual({ source: 'persistent' });
    expect(blastReason(true, state('partial'))).toEqual({
      source: 'persistent',
      reason: 'index_partial',
    });
    expect(blastReason(true, state('failed', 'index_failed'))).toEqual({
      source: 'ripgrep',
      reason: 'index_failed',
    });
    expect(blastReason(true, state('degraded', 'repo_too_large'))).toEqual({
      source: 'ripgrep',
      reason: 'repo_too_large',
    });
    expect(blastReason(true, state('degraded'))).toEqual({ source: 'ripgrep', reason: 'no_data' });
    expect(blastReason(true, null)).toEqual({ source: 'ripgrep', reason: 'no_data' });
  });
});

describe('getBlastRadius — reason on the result', () => {
  const cases: Array<[string, boolean, IndexState | null, boolean, string | undefined]> = [
    ['full', true, state('full'), false, undefined],
    ['partial', true, state('partial'), true, 'index_partial'],
    ['failed', true, state('failed', 'index_failed'), true, 'index_failed'],
    ['degraded + repo_too_large', true, state('degraded', 'repo_too_large'), true, 'repo_too_large'],
    ['no row', true, null, true, 'no_data'],
    ['flag off', false, state('full'), true, 'flag_off'],
  ];
  for (const [label, flag, s, degraded, reason] of cases) {
    it(`${label} → degraded=${degraded}, reason=${reason ?? '—'}`, async () => {
      const svc = buildService({ flag, repo: emptyRepo(s) });
      const res = await svc.getBlastRadius('r1', ['src/a.ts']);
      expect(res.degraded).toBe(degraded);
      expect(res.reason).toBe(reason);
    });
  }

  it('never throws when the read model throws (falls back, degraded)', async () => {
    const svc = buildService({ flag: true, repo: emptyRepo(state('full')) });
    (svc as unknown as { repo: Record<string, unknown> }).repo = {
      tryGetIndexState: async () => state('full'),
      getSymbolRows: async () => {
        throw new Error('boom');
      },
      getRepoBasics: async () => null,
    };
    const res = await svc.getBlastRadius('r1', ['src/a.ts']);
    expect(res.degraded).toBe(true);
    expect(res.reason).toBe('index_failed');
    expect(res.callers).toEqual([]);
  });
});

describe('getBlastRadius — persistent path callers', () => {
  it('caps callers per symbol at MAX_CALLERS_PER_SYMBOL, highest rank first; other symbols keep theirs', async () => {
    const callers: ResolvedCallerRow[] = [];
    for (let i = 0; i < 25; i++) {
      callers.push({ fromPath: `src/c${i}.ts`, toSymbol: 'foo', declFile: 'src/a.ts', line: 3, rank: i });
    }
    callers.push({ fromPath: 'src/other.ts', toSymbol: 'bar', declFile: 'src/a.ts', line: 7, rank: 0 });
    const repo: FakeRepo = {
      state: state('full'),
      symbols: [sym('src/a.ts', 'foo'), sym('src/a.ts', 'bar', 20)],
      callers,
      facts: [],
    };
    const res = await buildService({ flag: true, repo }).getBlastRadius('r1', ['src/a.ts']);
    const foo = res.callers.filter((c) => c.viaSymbol === 'foo');
    expect(MAX_CALLERS_PER_SYMBOL).toBe(20);
    expect(foo).toHaveLength(MAX_CALLERS_PER_SYMBOL);
    expect(foo[0]!.rank).toBe(24);
    expect(foo.map((c) => c.rank)).not.toContain(4);
    expect(res.callers.filter((c) => c.viaSymbol === 'bar')).toHaveLength(1);
  });

  it('drops a reference from the declaring file itself', async () => {
    const repo: FakeRepo = {
      state: state('full'),
      symbols: [sym('src/a.ts', 'foo')],
      callers: [
        { fromPath: 'src/a.ts', toSymbol: 'foo', declFile: 'src/a.ts', line: 10, rank: 5 },
        { fromPath: 'src/b.ts', toSymbol: 'foo', declFile: 'src/a.ts', line: 2, rank: 1 },
      ],
      facts: [],
    };
    const res = await buildService({ flag: true, repo }).getBlastRadius('r1', ['src/a.ts']);
    expect(res.callers.map((c) => c.file)).toEqual(['src/b.ts']);
    expect(res.callers[0]!.viaFile).toBe('src/a.ts');
  });

  it('keeps two same-name symbols in different files apart', async () => {
    const repo: FakeRepo = {
      state: state('full'),
      symbols: [sym('src/a.ts', 'run'), sym('src/b.ts', 'run')],
      callers: [
        { fromPath: 'src/x.ts', toSymbol: 'run', declFile: 'src/a.ts', line: 1, rank: 1 },
        { fromPath: 'src/x.ts', toSymbol: 'run', declFile: 'src/b.ts', line: 1, rank: 1 },
      ],
      facts: [],
    };
    const res = await buildService({ flag: true, repo }).getBlastRadius('r1', [
      'src/a.ts',
      'src/b.ts',
    ]);
    expect(res.callers.map((c) => c.viaFile).sort()).toEqual(['src/a.ts', 'src/b.ts']);
  });

  it('builds factsByFile from the capped caller files only', async () => {
    const callers: ResolvedCallerRow[] = [];
    for (let i = 0; i < 25; i++) {
      callers.push({ fromPath: `src/c${i}.ts`, toSymbol: 'foo', declFile: 'src/a.ts', line: 1, rank: i });
    }
    const facts: IndexerFileFactsRow[] = callers.map((c) => ({
      filePath: c.fromPath,
      endpoints: [`GET /${c.fromPath}`],
      crons: [],
    }));
    const repo: FakeRepo = { state: state('full'), symbols: [sym('src/a.ts', 'foo')], callers, facts };
    const res = await buildService({ flag: true, repo }).getBlastRadius('r1', ['src/a.ts']);
    const callerFiles = new Set(res.callers.map((c) => c.file));
    const factKeys = Object.keys(res.factsByFile ?? {});
    expect(factKeys.length).toBe(MAX_CALLERS_PER_SYMBOL);
    for (const k of factKeys) expect(callerFiles.has(k)).toBe(true);
    expect(res.impactedEndpoints).toHaveLength(MAX_CALLERS_PER_SYMBOL);
    expect(res.factsByFile?.['src/c0.ts']).toBeUndefined();
  });
});

describe('capCallersPerSymbol', () => {
  it('orders by rank desc, then file, then line', () => {
    const row = (file: string, line: number, rank: number): BlastCallerRow => ({
      file,
      line,
      rank,
      symbol: 's',
      viaSymbol: 'foo',
      viaFile: 'a.ts',
    });
    const out = capCallersPerSymbol([row('b.ts', 1, 0), row('a.ts', 9, 0), row('a.ts', 2, 0), row('z.ts', 1, 3)]);
    expect(out.map((r) => `${r.file}:${r.line}`)).toEqual(['z.ts:1', 'a.ts:2', 'a.ts:9', 'b.ts:1']);
  });
});
