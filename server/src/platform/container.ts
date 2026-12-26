import { readFile } from 'node:fs/promises';
import type {
  AuthProvider,
  SecretsProvider,
  GitHubClient,
  GitClient,
  CodeIndex,
  Embedder,
  LLMProvider,
  SkillArchiveReader,
} from '@devdigest/shared';
import type { AppConfig } from './config.js';
import type { Db } from '../db/client.js';
import { JobRunner } from './jobs.js';
import { runBus, type RunBus } from './sse.js';
import { LocalSecretsProvider } from '../adapters/secrets/local.js';
import { LocalNoAuthProvider } from '../adapters/auth/local.js';
import { OctokitGitHubClient } from '../adapters/github/octokit.js';
import { SimpleGitClient } from '../adapters/git/simple-git.js';
import { RipgrepCodeIndex } from '../adapters/codeindex/ripgrep.js';
import { OpenAIProvider } from '../adapters/llm/openai.js';
import { AnthropicProvider } from '../adapters/llm/anthropic.js';
import { OpenAIEmbedder } from '../adapters/embedder/openai.js';
import { OpenRouterProvider } from '@devdigest/reviewer-core';
import { estimateCost } from '../adapters/llm/pricing.js';
import { PriceBook } from './price-book.js';
import { ConfigError } from './errors.js';
import { AgentsRepository } from '../modules/agents/repository.js';
import { ReviewRepository } from '../modules/reviews/repository.js';
import { diffFromPrFiles } from '../modules/reviews/pr-files-diff.js';
import type { RepoIntel } from '../modules/repo-intel/types.js';
import { RepoIntelService } from '../modules/repo-intel/service.js';
import { type DepGraph, DepCruiseGraph } from '../adapters/depgraph/index.js';
import { type Tokenizer, TiktokenTokenizer } from '../adapters/tokenizer/index.js';
import { FflateSkillArchive, zipTextFiles } from '../adapters/skill-archive/index.js';
import { SkillsRepository } from '../modules/skills/repository.js';
import { SkillsService } from '../modules/skills/service.js';
import { ConventionsRepository } from '../modules/conventions/repository.js';
import { ConventionsService } from '../modules/conventions/service.js';
import {
  defaultFeatureModel,
  getFeatureModelOverride,
} from '../modules/settings/feature-models.js';
import { readContainedFile } from './contained-read.js';
import { IntentRepository } from '../modules/intent/repository.js';
import { IntentService } from '../modules/intent/service.js';
import { SmartDiffRepository } from '../modules/smart-diff/repository.js';
import { SmartDiffService } from '../modules/smart-diff/service.js';
import { BlastRepository } from '../modules/blast/repository.js';
import { BlastService } from '../modules/blast/service.js';
import { PullLookupRepository } from '../modules/pulls/repository.js';
import { PullLookupService } from '../modules/pulls/service.js';
import { RunQueryService } from '../modules/reviews/run-query.service.js';
import { MultiAgentQueryService } from '../modules/reviews/multi-agent-query.service.js';
import { ProjectContextRepository } from '../modules/project-context/repository.js';
import { ProjectContextService } from '../modules/project-context/service.js';
import { OnboardingRepository } from '../modules/onboarding/repository.js';
import { OnboardingService } from '../modules/onboarding/service.js';
import { ONBOARDING_JOB_KIND, ONBOARDING_LIMITS } from '../modules/onboarding/constants.js';
import { loadPromptTemplate } from './prompts.js';
import { wrapUntrusted } from './prompt.js';
import { BriefRepository } from '../modules/brief/repository.js';
import { BriefService } from '../modules/brief/service.js';
import type { BriefLog } from '../modules/brief/ports.js';
import { BRIEF_LIMITS } from '../modules/brief/constants.js';
import { CiRepository } from '../modules/ci/repository.js';
import { CiService } from '../modules/ci/service.js';

/** Classifier timeout for the review pre-step (M3); a slow model never blocks a review long. */
const INTENT_TIMEOUT_MS = 20_000;

/** The intent step's text log surface over a PR Brief request log (linked-issue fetch). */
function briefIntentLog(log: BriefLog) {
  const info = (msg: string) => log.info({ step: 'issues' }, msg);
  return {
    info,
    tool: info,
    result: info,
    error: (msg: string) => log.warn({ step: 'issues' }, msg),
    step: <T>(_label: string, fn: () => Promise<T>) => fn(),
  };
}

/**
 * DI container. One per app instance. Holds config, db, the JobRunner,
 * the SSE bus, and lazily-constructed adapters resolved through SecretsProvider.
 *
 * Tests construct a container with `overrides` to inject mock adapters; the
 * Services depend on these interfaces, not the concrete classes.
 */
export interface ContainerOverrides {
  secrets?: SecretsProvider;
  auth?: AuthProvider;
  github?: GitHubClient;
  git?: GitClient;
  codeIndex?: CodeIndex;
  embedder?: Embedder;
  /** Pre-built providers by id (skip key lookup). */
  llm?: Partial<Record<'openai' | 'anthropic' | 'openrouter', LLMProvider>>;
  /** repo-intel facade (T1.1+) — tests inject mock RepoIntel implementations. */
  repoIntel?: RepoIntel;
  /** repo-intel T3 adapters — only the indexer pipeline reads these. */
  depgraph?: DepGraph;
  tokenizer?: Tokenizer;
  skillArchive?: SkillArchiveReader;
}

export class Container {
  readonly config: AppConfig;
  readonly db: Db;
  readonly secrets: SecretsProvider;
  readonly auth: AuthProvider;
  readonly jobs: JobRunner;
  readonly runBus: RunBus;

  private _git?: GitClient;
  private _github?: GitHubClient;
  private _codeIndex?: CodeIndex;
  private _embedder?: Embedder;
  private llmCache = new Map<string, LLMProvider>();

  // Shared repositories for cross-cutting entities (agents, reviews/pulls,
  // runs). Constructed here, in the composition root, so consuming modules use
  // `container.agentsRepo` instead of reaching into another module's folder.
  private _agentsRepo?: AgentsRepository;
  private _reviewRepo?: ReviewRepository;
  private _repoIntel?: RepoIntel;
  private _depgraph?: DepGraph;
  private _tokenizer?: Tokenizer;
  private _skillArchive?: SkillArchiveReader;
  private _skillsService?: SkillsService;
  private _conventionsService?: ConventionsService;
  private _intentService?: IntentService;
  private _smartDiffService?: SmartDiffService;
  private _blastService?: BlastService;
  private _priceBook?: PriceBook;
  private _pullLookupService?: PullLookupService;
  private _runQueryService?: RunQueryService;
  private _multiAgentQueryService?: MultiAgentQueryService;
  private _projectContextService?: ProjectContextService;
  private _onboardingService?: OnboardingService;
  private _briefService?: BriefService;
  private _ciService?: CiService;

  constructor(config: AppConfig, db: Db, private overrides: ContainerOverrides = {}) {
    this.config = config;
    this.db = db;
    this.secrets = overrides.secrets ?? new LocalSecretsProvider(config.secretsPath);
    this.auth = overrides.auth ?? new LocalNoAuthProvider(db);
    this.runBus = runBus;
    this.jobs = new JobRunner(db);
  }

  get git(): GitClient {
    if (this.overrides.git) return this.overrides.git;
    this._git ??= new SimpleGitClient(this.config.cloneDir, {
      getToken: () => this.secrets.get('GITHUB_TOKEN'),
    });
    return this._git;
  }

  get agentsRepo(): AgentsRepository {
    return (this._agentsRepo ??= new AgentsRepository(this.db));
  }

  get reviewRepo(): ReviewRepository {
    return (this._reviewRepo ??= new ReviewRepository(this.db));
  }

  get codeIndex(): CodeIndex {
    if (this.overrides.codeIndex) return this.overrides.codeIndex;
    this._codeIndex ??= new RipgrepCodeIndex(this.git);
    return this._codeIndex;
  }

  /**
   * The repo-intel facade (T1.1). All higher-level features (reviews,
   * blast/onboarding migrations, phantom-gate) code against this interface.
   * Tests inject a mock via `ContainerOverrides.repoIntel`.
   */
  get repoIntel(): RepoIntel {
    if (this.overrides.repoIntel) return this.overrides.repoIntel;
    this._repoIntel ??= new RepoIntelService(this);
    return this._repoIntel;
  }

  /** Import-graph builder (dependency-cruiser). T3 indexer pipeline only. */
  get depgraph(): DepGraph {
    if (this.overrides.depgraph) return this.overrides.depgraph;
    this._depgraph ??= new DepCruiseGraph();
    return this._depgraph;
  }

  /** In-memory zip reader for skill import (never writes to disk, never executes). */
  get skillArchive(): SkillArchiveReader {
    if (this.overrides.skillArchive) return this.overrides.skillArchive;
    return (this._skillArchive ??= new FflateSkillArchive());
  }

  /** Skills use cases (M2), wired with their ports. */
  get skillsService(): SkillsService {
    return (this._skillsService ??= new SkillsService({
      store: new SkillsRepository(this.db),
      archive: this.skillArchive,
    }));
  }

  /** Conventions extractor use cases (M2), wired with their ports. */
  get conventionsService(): ConventionsService {
    return (this._conventionsService ??= new ConventionsService({
      store: new ConventionsRepository(this.db),
      skills: this.skillsService,
      samples: (repoId, n) => this.repoIntel.getConventionSamples(repoId, n),
      readFile: readContainedFile,
      resolveModel: async (workspaceId) =>
        (await getFeatureModelOverride(this, workspaceId, 'conventions')) ??
        defaultFeatureModel('conventions'),
      llm: (provider) => this.llm(provider),
    }));
  }

  /** PR intent use cases (M3): the review pre-step, `GET /pulls/:id/intent` and recalculate. */
  get intentService(): IntentService {
    return (this._intentService ??= new IntentService({
      store: new IntentRepository(this.db),
      github: () => this.github(),
      showFile: (repo, sha, path, opts) => this.git.showFile(repo, sha, path, opts),
      readFile: readContainedFile,
      resolveModel: async (workspaceId) =>
        (await getFeatureModelOverride(this, workspaceId, 'review_intent')) ??
        defaultFeatureModel('review_intent'),
      llm: (provider) => this.llm(provider),
      timeoutMs: INTENT_TIMEOUT_MS,
      loadDiff: async ({ prId, repo, base, headSha }) => {
        try {
          const diff = await this.git.diff(repo, base, headSha);
          if (diff.files.length > 0) return diff;
        } catch {
          /* fall through to pr_files reconstruction */
        }
        return diffFromPrFiles(new ReviewRepository(this.db), prId);
      },
    }));
  }

  /** Smart Diff (M3): `GET /pulls/:id/smart-diff`, deterministic, no model call. */
  get smartDiffService(): SmartDiffService {
    return (this._smartDiffService ??= new SmartDiffService({ store: new SmartDiffRepository(this.db) }));
  }

  /** Blast radius + prior PRs (M4): `GET /pulls/:id/blast`, `GET /pulls/:id/history`. */
  get blastService(): BlastService {
    return (this._blastService ??= new BlastService({
      store: new BlastRepository(this.db),
      blast: (repoId, paths) => this.repoIntel.getBlastRadius(repoId, paths),
      logPaths: (repo, ref, paths, limit) => this.git.logPaths(repo, ref, paths, limit),
      github: () => this.github(),
    }));
  }

  /** PR lookup (`GET /pulls/resolve`): GitHub owner/name + number → internal ids. */
  get pullLookupService(): PullLookupService {
    return (this._pullLookupService ??= new PullLookupService({
      store: new PullLookupRepository(this.db),
    }));
  }

  /** Single-run read (`GET /runs/:id`): run status + its review. */
  get runQueryService(): RunQueryService {
    return (this._runQueryService ??= new RunQueryService({ runs: this.reviewRepo }));
  }

  /** Multi-run reads (M7): `GET /pulls/:id/multi-agent`, `GET /agents/run-estimates`. */
  get multiAgentQueryService(): MultiAgentQueryService {
    return (this._multiAgentQueryService ??= new MultiAgentQueryService({ runs: this.reviewRepo }));
  }

  /**
   * Project context (M5): repo doc scan, per-repo agent / skill doc
   * attachments, and the docs a review run sends. Tokens use the same
   * tokenizer as the trace's skill blocks.
   */
  get projectContextService(): ProjectContextService {
    if (!this._projectContextService) {
      const store = new ProjectContextRepository(this.db);
      this._projectContextService = new ProjectContextService({
        scans: store,
        attachments: store,
        git: {
          sync: (repo, branch) => this.git.sync(repo, branch),
          listMarkdownFiles: (repo, sha) => this.git.listMarkdownFiles(repo, sha),
          resolveBranch: (repo, branch) => this.git.resolveBranch(repo, branch),
          readBlob: (repo, sha, path, maxBytes) => this.git.readBlob(repo, sha, path, maxBytes),
        },
        tokens: { count: (text) => this.tokenizer.count(text) },
        skills: {
          sentSkills: async (agentId) =>
            (await this.agentsRepo.linkedSkills(agentId))
              .filter((l) => l.enabled && l.skill.enabled)
              .map((l) => ({ id: l.skill.id, name: l.skill.name })),
        },
      });
    }
    return this._projectContextService;
  }

  /**
   * Onboarding tour (M5): stored tour, generation request, and the
   * `onboarding-generate` job body (one model call). The job's `done` is
   * swallowed here — nobody awaits it (server/INSIGHTS 2026-11-19).
   */
  get onboardingService(): OnboardingService {
    return (this._onboardingService ??= new OnboardingService({
      store: new OnboardingRepository(this.db),
      git: {
        listFiles: (repo, sha) => this.git.listFiles(repo, sha),
        readBlob: (repo, sha, path, maxBytes) => this.git.readBlob(repo, sha, path, maxBytes),
      },
      intel: {
        getIndexState: (repoId) => this.repoIntel.getIndexState(repoId),
        getTopFilesByRank: (repoId, n) => this.repoIntel.getTopFilesByRank(repoId, n),
        getCriticalPaths: (repoId) => this.repoIntel.getCriticalPaths(repoId),
        getEndpoints: (repoId, limit) => this.repoIntel.getEndpoints(repoId, limit),
      },
      tokens: { count: (text) => this.tokenizer.count(text) },
      resolveModel: async (workspaceId) =>
        (await getFeatureModelOverride(this, workspaceId, 'onboarding')) ??
        defaultFeatureModel('onboarding'),
      llm: (provider) => this.llm(provider),
      systemPrompt: () => loadPromptTemplate('onboarding.system.md'),
      wrap: wrapUntrusted,
      jobs: {
        enqueue: async (workspaceId, payload) => {
          const job = await this.jobs.enqueue(workspaceId, ONBOARDING_JOB_KIND, payload);
          job.done.catch(() => {});
          return { id: job.id };
        },
      },
      timeoutMs: ONBOARDING_LIMITS.modelTimeoutMs,
    }));
  }

  /**
   * PR Brief (M5): `GET` / `POST /pulls/:id/brief`. Inputs come from the
   * intent, blast, smart-diff and project-context services (never their
   * internals); one `risk_brief` model call per generation.
   */
  get briefService(): BriefService {
    return (this._briefService ??= new BriefService({
      store: new BriefRepository(this.db),
      intent: async (workspaceId, prId) => (await this.intentService.get(workspaceId, prId)).intent,
      blast: (workspaceId, prId, log) => this.blastService.getBlast(workspaceId, prId, log),
      smartDiff: (workspaceId, prId) => this.smartDiffService.get(workspaceId, prId),
      hunks: async ({ pull, repo }) => {
        const ref = { owner: repo.owner, name: repo.name };
        try {
          const diff = await this.git.diff(ref, pull.base, pull.headSha);
          if (diff.files.length > 0) return diff;
        } catch {
          /* fall through to pr_files reconstruction */
        }
        return diffFromPrFiles(this.reviewRepo, pull.id);
      },
      issues: (repo, pull, log) => this.intentService.linkedIssues(repo, pull, briefIntentLog(log)),
      specs: async (repo, base, log) =>
        (
          await this.projectContextService.resolveRepoDocs(
            { repo: { id: repo.id, owner: repo.owner, name: repo.name, clonePath: repo.clonePath }, base },
            { info: (msg) => log.info({ step: 'specs' }, msg), error: (msg) => log.warn({ step: 'specs' }, msg) },
          )
        ).docs.map((doc) => ({ path: doc.path, text: doc.text })),
      tokens: { count: (text) => this.tokenizer.count(text) },
      resolveModel: async (workspaceId) =>
        (await getFeatureModelOverride(this, workspaceId, 'risk_brief')) ?? defaultFeatureModel('risk_brief'),
      llm: (provider) => this.llm(provider),
      systemPrompt: () => loadPromptTemplate('brief.system.md'),
      wrap: wrapUntrusted,
      timeoutMs: BRIEF_LIMITS.timeoutMs,
    }));
  }

  /** Export to CI (M6): file generation, export PR / zip, import of Actions runs. No LLM. */
  get ciService(): CiService {
    return (this._ciService ??= new CiService({
      store: new CiRepository(this.db),
      agents: {
        get: async (workspaceId, agentId) => {
          const row = await this.agentsRepo.getById(workspaceId, agentId);
          return row && {
            id: row.id,
            name: row.name,
            version: row.version,
            provider: row.provider,
            model: row.model,
            systemPrompt: row.systemPrompt,
            strategy: row.strategy,
            ciFailOn: row.ciFailOn,
          };
        },
        activeSkills: async (agentId) =>
          (await this.agentsRepo.linkedSkills(agentId))
            .filter((l) => l.enabled && l.skill.enabled)
            .map((l) => ({ id: l.skill.id, name: l.skill.name, body: l.skill.body })),
      },
      github: () => this.github(),
      readBundle: () =>
        readFile(this.config.runnerBundlePath, 'utf8').catch((err: NodeJS.ErrnoException) => {
          if (err.code === 'ENOENT') return null;
          throw err;
        }),
      zip: zipTextFiles,
      readZipText: (archive, path, maxBytes) => this.skillArchive.readText(archive, path, maxBytes),
    }));
  }

  /** Token counter (js-tiktoken) for the repo-map budget search. */
  get tokenizer(): Tokenizer {
    if (this.overrides.tokenizer) return this.overrides.tokenizer;
    this._tokenizer ??= new TiktokenTokenizer();
    return this._tokenizer;
  }

  /**
   * Live OpenRouter pricing for cost attribution. The lister builds a bare
   * OpenRouter provider just for `/models` (no estimator needed) and degrades to
   * `[]` when no key is configured; the static `estimateCost` table is the
   * fallback for OpenAI/Anthropic and a cold/cold-failed cache.
   */
  get priceBook(): PriceBook {
    this._priceBook ??= new PriceBook(async () => {
      try {
        const key = await this.secrets.get('OPENROUTER_API_KEY');
        if (!key) return [];
        return await new OpenRouterProvider(key).listModels();
      } catch {
        return [];
      }
    }, estimateCost);
    return this._priceBook;
  }

  async github(): Promise<GitHubClient> {
    if (this.overrides.github) return this.overrides.github;
    if (this._github) return this._github;
    const token = await this.secrets.get('GITHUB_TOKEN');
    if (!token) throw new ConfigError('GITHUB_TOKEN is not configured');
    this._github = new OctokitGitHubClient(token);
    return this._github;
  }

  /** Resolve an LLM provider by id; constructs from the secret key, cached. */
  async llm(id: 'openai' | 'anthropic' | 'openrouter'): Promise<LLMProvider> {
    const injected = this.overrides.llm?.[id];
    if (injected) return injected;
    const cached = this.llmCache.get(id);
    if (cached) return cached;
    const provider = await this.buildLlm(id);
    this.llmCache.set(id, provider);
    return provider;
  }

  /**
   * S11 (security hardening) — a provider built from a CANDIDATE key,
   * neither read from nor written to the secrets store and not cached. Used
   * by "Test connection" so a typo is verified before it can overwrite a
   * working key.
   */
  async llmWithKey(id: 'openai' | 'anthropic' | 'openrouter', key: string): Promise<LLMProvider> {
    const injected = this.overrides.llm?.[id];
    if (injected) return injected;
    return this.buildLlm(id, key);
  }

  /** S11 — a GitHub client for a candidate token, not persisted or cached. */
  githubWithToken(token: string): GitHubClient {
    return this.overrides.github ?? new OctokitGitHubClient(token);
  }

  private async buildLlm(
    id: 'openai' | 'anthropic' | 'openrouter',
    keyOverride?: string,
  ): Promise<LLMProvider> {
    if (id === 'openai') {
      const key = keyOverride ?? (await this.secrets.get('OPENAI_API_KEY'));
      if (!key) throw new ConfigError('OPENAI_API_KEY is not configured');
      return new OpenAIProvider(key);
    }
    if (id === 'openrouter') {
      // Single OpenRouter provider lives in reviewer-core (shared with the CI
      // runner); inject the PriceBook so cost attribution uses LIVE OpenRouter
      // prices (with the static table as a fallback) rather than a hardcoded one.
      const key = keyOverride ?? (await this.secrets.get('OPENROUTER_API_KEY'));
      if (!key) throw new ConfigError('OPENROUTER_API_KEY is not configured');
      return new OpenRouterProvider(key, {
        estimateCost: (model, tokensIn, tokensOut) =>
          this.priceBook.estimate(model, tokensIn, tokensOut),
      });
    }
    const key = keyOverride ?? (await this.secrets.get('ANTHROPIC_API_KEY'));
    if (!key) throw new ConfigError('ANTHROPIC_API_KEY is not configured');
    return new AnthropicProvider(key);
  }

  async embedder(): Promise<Embedder> {
    // Injected embedders (tests) always win. Otherwise embeddings are gated by
    // config: when disabled we throw BEFORE constructing the OpenAI client, so
    // the app makes ZERO OpenAI requests. All callers wrap this in try/catch and
    // degrade gracefully (memory/RAG simply returns no hits).
    if (this.overrides.embedder) return this.overrides.embedder;
    if (!this.config.embeddingsEnabled) {
      throw new ConfigError('Embeddings are disabled (set EMBEDDINGS_ENABLED=true to enable memory/RAG)');
    }
    if (this._embedder) return this._embedder;
    const openai = await this.llm('openai');
    this._embedder = new OpenAIEmbedder(openai);
    return this._embedder;
  }

  /**
   * Drop cached provider clients so the next resolve picks up changed secrets.
   * Call after persisting a new API key/PAT via SecretsProvider.set.
   */
  invalidateSecretCaches(): void {
    this.llmCache.clear();
    this._github = undefined;
    this._embedder = undefined;
  }
}
