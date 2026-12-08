import { simpleGit, type SimpleGit } from 'simple-git';
import { join, resolve, sep } from 'node:path';
import { mkdir, readFile, access, rm, realpath } from 'node:fs/promises';
import { constants } from 'node:fs';
import type {
  GitClient,
  RepoRef,
  CloneOptions,
  UnifiedDiff,
  BlameLine,
  GitCommit,
  GitPathCommit,
  GitBlobRead,
} from '@devdigest/shared';
import { parseUnifiedDiff } from './diff-parser.js';

/**
 * Depth fetched by `sync()`. Deeper than the shallow clone (CLONE_DEPTH=1) so the
 * previously-indexed sha is usually reachable, keeping the resync diff incremental;
 * when it isn't, the indexer falls back to a full reindex.
 */
const RESYNC_FETCH_DEPTH = 50;

/** Only origin whose clones/fetches ever receive the GitHub token. */
const GITHUB_ORIGIN = 'https://github.com/';

/**
 * Environment passed to authenticated git subprocesses. An explicit
 * allow-list rather than `...process.env`: simple-git's unsafe-operations
 * guard rejects the whole call when vars such as `EDITOR`/`PAGER`/
 * `GIT_SSH_COMMAND` are present, and nothing else from the server's
 * environment needs to reach git.
 */
const PASSTHROUGH_ENV = [
  'PATH',
  'HOME',
  'LANG',
  'LC_ALL',
  'TMPDIR',
  'SYSTEMROOT',
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'NO_PROXY',
  'http_proxy',
  'https_proxy',
  'no_proxy',
  'SSL_CERT_FILE',
  'SSL_CERT_DIR',
  'GIT_SSL_CAINFO',
] as const;

export interface SimpleGitClientOptions {
  /**
   * Resolves the GitHub token for network operations (clone/fetch). Read on
   * every call so a token saved in Settings applies without a restart.
   */
  getToken?: () => Promise<string | undefined>;
}

/** A repo ref whose owner/name is not a plain directory name. */
export class UnsafeClonePathError extends Error {
  constructor(repo: RepoRef) {
    super(`Refusing a clone path outside the clone directory for '${repo.owner}/${repo.name}'`);
    this.name = 'UnsafeClonePathError';
  }
}

/**
 * Git environment variables this adapter sets on purpose. simple-git 4's
 * environment guard both REJECTS such vars when passed via `.env()` and
 * silently STRIPS them from the inherited `process.env` unless allowed — the
 * latter would quietly drop `GIT_TERMINAL_PROMPT=0` and let a private clone
 * hang on a credential prompt. Everything else stays guarded.
 */
const ALLOWED_GIT_ENV = [
  'GIT_TERMINAL_PROMPT',
  'GCM_INTERACTIVE',
  'GIT_CONFIG_COUNT',
  'GIT_CONFIG_KEY_0',
  'GIT_CONFIG_VALUE_0',
];

/** `-c` keys this adapter passes itself (simple-git 4 warns on, and its next
 *  major blocks, config keys outside its known-safe list). */
const ALLOWED_GIT_CONFIG = ['core.symlinks'];

/** The only way this adapter builds a simple-git instance. */
function gitAt(baseDir: string): SimpleGit {
  return simpleGit({ baseDir, allowEnvironment: ALLOWED_GIT_ENV, allowConfig: ALLOWED_GIT_CONFIG });
}

function isPlainSegment(s: string): boolean {
  return (
    s.length > 0 && s !== '.' && s !== '..' && !s.includes('/') && !s.includes('\\') && !s.includes('\0')
  );
}

/**
 * GitClient over simple-git. Repos clone to
 * `<cloneDir>/<owner>/<repo>`. We NEVER execute repo code — only git ops.
 *
 * S1 (security hardening):
 *  - `clonePathFor` proves the path stays inside `cloneDir` before any
 *    `rm`/`clone` — the second line of defence behind `parseRepoUrl`.
 *  - The GitHub token goes in as an `http.https://github.com/.extraHeader`
 *    through `GIT_CONFIG_*` env for one command at a time. It is never put in
 *    the remote URL, so it never lands in the clone's `.git/config`, and it is
 *    scoped to github.com so a redirect cannot carry it to another host.
 */
export class SimpleGitClient implements GitClient {
  private readonly root: string;

  constructor(
    cloneDir: string,
    private opts: SimpleGitClientOptions = {},
  ) {
    this.root = resolve(cloneDir);
    // Force non-interactive auth so an unauthenticated/private clone fails in
    // ~1s with a clear error instead of hanging on a credential prompt until the
    // job timeout. Set on process.env (inherited by git subprocesses); kept
    // there by ALLOWED_GIT_ENV, which simple-git 4 would otherwise strip.
    process.env.GIT_TERMINAL_PROMPT ??= '0';
    process.env.GCM_INTERACTIVE ??= 'never';
  }

  clonePathFor(repo: RepoRef): string {
    if (!isPlainSegment(repo.owner) || !isPlainSegment(repo.name)) {
      throw new UnsafeClonePathError(repo);
    }
    const dest = resolve(this.root, repo.owner, repo.name);
    if (!dest.startsWith(this.root + sep)) throw new UnsafeClonePathError(repo);
    return dest;
  }

  private git(repo: RepoRef): SimpleGit {
    return gitAt(this.clonePathFor(repo));
  }

  /**
   * A simple-git instance for commands that talk to the network. With a token,
   * auth goes in through `GIT_CONFIG_COUNT/KEY/VALUE` — guarded by simple-git
   * and allowed only via ALLOWED_GIT_ENV, for config this class builds itself.
   */
  private async netGit(baseDir: string): Promise<SimpleGit> {
    const token = await this.opts.getToken?.();
    if (!token) return gitAt(baseDir);
    const env: Record<string, string> = {};
    for (const key of PASSTHROUGH_ENV) {
      const v = process.env[key];
      if (v !== undefined) env[key] = v;
    }
    const basic = Buffer.from(`x-access-token:${token}`).toString('base64');
    env.GIT_TERMINAL_PROMPT = '0';
    env.GCM_INTERACTIVE = 'never';
    env.GIT_CONFIG_COUNT = '1';
    env.GIT_CONFIG_KEY_0 = `http.${GITHUB_ORIGIN}.extraHeader`;
    env.GIT_CONFIG_VALUE_0 = `Authorization: Basic ${basic}`;
    return gitAt(baseDir).env(env);
  }

  /**
   * Clones made before S1 carry the PAT inside `origin`
   * (`https://x-access-token:<pat>@github.com/...`). Rewrite such a remote to
   * the canonical credential-free URL; auth now comes from `netGit`.
   */
  private async scrubRemote(dest: string, repo: RepoRef): Promise<void> {
    const g = gitAt(dest);
    const current = await g.remote(['get-url', 'origin']).catch(() => undefined);
    if (typeof current === 'string' && /^https:\/\/[^/]*@/.test(current.trim())) {
      await g.remote(['set-url', 'origin', `${GITHUB_ORIGIN}${repo.owner}/${repo.name}.git`]);
    }
  }

  private async exists(path: string): Promise<boolean> {
    try {
      await access(path, constants.F_OK);
      return true;
    } catch {
      return false;
    }
  }

  async clone(repo: RepoRef, url: string, opts?: CloneOptions): Promise<{ path: string }> {
    const dest = this.clonePathFor(repo);
    await mkdir(join(this.root, repo.owner), { recursive: true });
    if (await this.exists(join(dest, '.git'))) {
      // already cloned → fetch latest
      await this.scrubRemote(dest, repo);
      await (await this.netGit(dest)).fetch();
      return { path: dest };
    }
    // A prior clone may have timed out mid-write, leaving a partial dir without
    // a .git — git clone refuses a non-empty dest, so clear it first.
    if (await this.exists(dest)) await rm(dest, { recursive: true, force: true });
    // `core.symlinks=false`: a symlink committed to the (untrusted) repo is
    // checked out as a small text file holding its target, not a live link
    // out of the clone (S6). Reads are containment-checked regardless, since
    // clones made before this change still have real symlinks.
    const args: string[] = ['clone', '-c', 'core.symlinks=false'];
    if (opts?.depth) args.push('--depth', String(opts.depth));
    if (opts?.branch) args.push('--branch', opts.branch);
    // `--end-of-options`: the URL and destination can never be read as flags.
    args.push('--end-of-options', url, dest);
    await (await this.netGit(this.root)).raw(args);
    return { path: dest };
  }

  async fetchPullHead(repo: RepoRef, n: number): Promise<void> {
    // Fetch the PR head ref into a local ref (GitHub exposes pull/<n>/head).
    const dest = this.clonePathFor(repo);
    await this.scrubRemote(dest, repo);
    await (await this.netGit(dest)).fetch(['origin', `pull/${n}/head:pr-${n}`]);
  }

  async sync(repo: RepoRef, branch: string): Promise<{ head: string }> {
    // Resync the read-only mirror to upstream. A bare `fetch` only moves
    // `origin/<branch>`, so we `reset --hard` to advance local HEAD + worktree —
    // safe here because we never commit to or run code from the clone.
    // Fetch a bounded depth (> the shallow CLONE_DEPTH) so the prior indexed sha
    // is usually reachable for an incremental diff; the indexer falls back to a
    // full reindex when it isn't.
    const dest = this.clonePathFor(repo);
    await this.scrubRemote(dest, repo);
    await (await this.netGit(dest)).fetch(['origin', branch, '--depth', String(RESYNC_FETCH_DEPTH)]);
    const g = this.git(repo);
    await g.reset(['--hard', `origin/${branch}`]);
    return { head: (await g.revparse(['HEAD'])).trim() };
  }

  async currentHead(repo: RepoRef): Promise<string> {
    return (await this.git(repo).revparse(['HEAD'])).trim();
  }

  async diff(repo: RepoRef, base: string, head: string): Promise<UnifiedDiff> {
    const raw = await this.git(repo).diff([`${base}...${head}`]);
    return parseUnifiedDiff(raw);
  }

  /**
   * `git diff --name-only base..head` — used by the incremental indexer to
   * pick the file set that changed since `last_indexed_sha`. Two-dot is
   * intentional (commits reachable from `head` but not `base`), unlike the
   * three-dot symmetric form `diff()` uses for review diffs.
   */
  async diffNameOnly(repo: RepoRef, base: string, head: string): Promise<string[]> {
    if (base === head) return [];
    const raw = await this.git(repo).raw(['diff', '--name-only', `${base}..${head}`]);
    return raw
      .split('\n')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
  }

  async blame(repo: RepoRef, path: string): Promise<BlameLine[]> {
    const raw = await this.git(repo).raw(['blame', '--line-porcelain', '--', path]);
    return parseBlamePorcelain(raw);
  }

  async log(repo: RepoRef, path?: string): Promise<GitCommit[]> {
    const log = await this.git(repo).log(path ? { file: path } : undefined);
    return log.all.map((c) => ({
      sha: c.hash,
      message: c.message,
      author: c.author_name,
      date: c.date,
    }));
  }

  /**
   * Commits on `ref` that touched any of `paths`, newest first (M4 prior PRs).
   * `ref` is a DB-sourced branch name: anything that is not a plain branch name
   * is refused, it goes after `--end-of-options`, and paths go after `--` as
   * `:(literal)` pathspecs. `-z` keeps non-ASCII paths unquoted. Tries
   * `origin/<ref>` first, then `<ref>`. Returns `[]` on refusal or ANY git
   * failure; never throws.
   */
  async logPaths(
    repo: RepoRef,
    ref: string,
    paths: string[],
    limit: number,
  ): Promise<GitPathCommit[]> {
    if (!isSafeBranchRef(ref)) return [];
    const specs = paths.filter((p) => p.length > 0 && !p.includes('\0')).map((p) => `:(literal)${p}`);
    if (specs.length === 0) return [];
    const n = Math.max(1, Math.min(Math.floor(limit) || 1, MAX_LOG_PATHS_LIMIT));
    let g: SimpleGit;
    try {
      g = this.git(repo);
    } catch {
      return [];
    }
    for (const candidate of [`origin/${ref}`, ref]) {
      try {
        const raw = await g.raw([
          'log',
          '-z',
          '--name-only',
          `--format=${LOG_REC}%H${LOG_SEP}%an${LOG_SEP}%aI${LOG_SEP}%s`,
          '-n',
          String(n),
          '--end-of-options',
          candidate,
          '--',
          ...specs,
        ]);
        return parsePathLog(raw);
      } catch {
        // Unknown ref (e.g. no remote-tracking branch) → try the next form.
      }
    }
    return [];
  }

  async readFile(repo: RepoRef, path: string): Promise<string> {
    // S6 — the clone is untrusted: prove the real path (after symlinks) is
    // still inside it before reading.
    const root = await realpath(this.clonePathFor(repo));
    const target = await realpath(resolve(root, path));
    if (!target.startsWith(root + sep)) {
      throw new Error(`Path escapes the repository checkout: ${path}`);
    }
    return readFile(target, 'utf8');
  }

  async showFile(
    repo: RepoRef,
    sha: string,
    path: string,
    opts: { maxBytes?: number } = {},
  ): Promise<string | null> {
    const maxBytes = opts.maxBytes ?? DEFAULT_SHOW_FILE_MAX_BYTES;
    if (!SHA_RE.test(sha)) return null;
    const rel = safeBlobPath(path);
    if (!rel) return null;
    try {
      const g = this.git(repo);
      // Mode check: a regular file only — never a symlink (120000) or a
      // submodule / tree, whose "content" would point somewhere else.
      // `-z`: NUL-terminated and never C-quoted, so non-ASCII paths compare
      // byte-for-byte with `rel` (default output quotes them).
      const entry = (await g.raw(['ls-tree', '-z', sha, '--', rel])).replace(/\0+$/, '');
      const m = entry.match(/^(\d{6}) blob ([0-9a-f]{40,64})\t([^\0]+)$/);
      if (!m || (m[1] !== '100644' && m[1] !== '100755') || m[3] !== rel) return null;
      const blob = m[2]!;
      const size = Number((await g.raw(['cat-file', '-s', blob])).trim());
      if (!Number.isFinite(size) || size > maxBytes) return null;
      return await g.raw(['cat-file', 'blob', blob]);
    } catch {
      return null;
    }
  }

  /**
   * M5 project context — every regular-blob `*.md` path at commit `sha`.
   * `ls-tree -r -z`: NUL-terminated, never C-quoted, so non-ASCII paths come
   * back byte-exact. Symlinks (120000), submodules and trees are dropped.
   * Returns `[]` on refusal or ANY git failure; never throws.
   */
  async listMarkdownFiles(repo: RepoRef, sha: string): Promise<string[]> {
    return (await this.listFiles(repo, sha)).filter((path) => path.toLowerCase().endsWith('.md'));
  }

  /**
   * M5 onboarding tour — every regular-blob path at commit `sha`. Same
   * `ls-tree -r -z` parse as `listMarkdownFiles`: byte-exact non-ASCII paths,
   * symlinks (120000), submodules and trees dropped. `[]` on refusal or ANY
   * git failure; never throws.
   */
  async listFiles(repo: RepoRef, sha: string): Promise<string[]> {
    if (!SHA_RE.test(sha)) return [];
    try {
      const raw = await this.git(repo).raw(['ls-tree', '-r', '-z', '--full-tree', sha]);
      const out: string[] = [];
      for (const entry of raw.split('\0')) {
        const m = entry.match(/^(\d{6}) blob [0-9a-f]{40,64}\t(.+)$/s);
        if (!m || (m[1] !== '100644' && m[1] !== '100755')) continue;
        out.push(m[2]!);
      }
      return out;
    } catch {
      return [];
    }
  }

  /**
   * Commit sha at the tip of `branch`: `origin/<branch>` first, then
   * `<branch>`. A ref that is not a plain branch name, or a missing branch,
   * returns `null`; never throws.
   */
  async resolveBranch(repo: RepoRef, branch: string): Promise<string | null> {
    if (!isSafeBranchRef(branch)) return null;
    let g: SimpleGit;
    try {
      g = this.git(repo);
    } catch {
      return null;
    }
    // Full `refs/...` names: the argument can never start with `-`, and a tag or
    // a sha with the same name as the branch is never picked up instead.
    for (const candidate of [`refs/remotes/origin/${branch}`, `refs/heads/${branch}`]) {
      try {
        const sha = (await g.raw(['rev-parse', '--verify', '--quiet', `${candidate}^{commit}`])).trim();
        if (/^[0-9a-f]{40,64}$/.test(sha)) return sha;
      } catch {
        // Missing ref → try the next form.
      }
    }
    return null;
  }

  /**
   * Contained read of a regular blob at commit `sha` as UTF-8 text (same path
   * and mode rules as `showFile`). `not_found` on refusal / missing path,
   * `too_large` over `maxBytes`, `binary` for a NUL byte or invalid UTF-8.
   * Never throws.
   */
  async readBlob(repo: RepoRef, sha: string, path: string, maxBytes: number): Promise<GitBlobRead> {
    if (!SHA_RE.test(sha)) return { kind: 'not_found' };
    const rel = safeBlobPath(path);
    if (!rel || rel !== path) return { kind: 'not_found' };
    try {
      const g = this.git(repo);
      // `:(literal)` — a path is a pathspec even after `--` (globs, `:(top)` magic),
      // so a stored path must never match a different file (server/INSIGHTS 2026-12-02).
      const entry = (
        await g.raw(['ls-tree', '-z', '--full-tree', '--end-of-options', sha, '--', `:(literal)${rel}`])
      ).replace(/\0+$/, '');
      const m = entry.match(/^(\d{6}) blob ([0-9a-f]{40,64})\t([^\0]+)$/);
      if (!m || (m[1] !== '100644' && m[1] !== '100755') || m[3] !== rel) return { kind: 'not_found' };
      const blob = m[2]!;
      const size = Number((await g.raw(['cat-file', '-s', blob])).trim());
      if (!Number.isFinite(size)) return { kind: 'not_found' };
      if (size > maxBytes) return { kind: 'too_large' };
      const bytes: unknown = await g.binaryCatFile(['blob', blob]);
      if (!Buffer.isBuffer(bytes)) return { kind: 'not_found' };
      if (bytes.includes(0)) return { kind: 'binary' };
      try {
        return { kind: 'ok', text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
      } catch {
        return { kind: 'binary' };
      }
    } catch {
      return { kind: 'not_found' };
    }
  }
}

/** Hard ceiling for `logPaths` `limit`, whatever the caller asks. */
const MAX_LOG_PATHS_LIMIT = 500;
/** Record start / field separator in the `logPaths` format (ASCII RS / US). */
const LOG_REC = '%x1e';
const LOG_SEP = '%x1f';

/**
 * A plain branch name we are willing to hand to `git log`: no leading `-`
 * (option injection), no `..` (range), no whitespace / control chars, no
 * revision syntax (`~ ^ : ? * [ \ @{`), ≤ 255 chars.
 */
function isSafeBranchRef(ref: string): boolean {
  if (!ref || ref.length > 255) return false;
  if (ref.startsWith('-') || ref.includes('..') || ref.includes('@{')) return false;
  // eslint-disable-next-line no-control-regex
  return !/[\s\x00-\x1f\x7f~^:?*[\\]/.test(ref);
}

/**
 * Parse `git log -z --name-only --format=<RS>sha<US>author<US>date<US>subject`.
 * Each record starts with RS; the header ends at the first newline / NUL and
 * the remaining NUL / newline-separated tokens are file paths (unquoted
 * thanks to `-z`).
 */
function parsePathLog(raw: string): GitPathCommit[] {
  const out: GitPathCommit[] = [];
  for (const record of raw.split('\x1e')) {
    if (!record) continue;
    const [header = '', ...rest] = record.split(/[\n\0]/);
    const [sha, author, date, subject] = header.split('\x1f');
    if (!sha || author === undefined || !date) continue;
    out.push({
      sha,
      author,
      date,
      message: subject ?? '',
      files: rest.filter((f) => f.length > 0),
    });
  }
  return out;
}

/** Default cap for `showFile` (spec/plan files are small text). */
const DEFAULT_SHOW_FILE_MAX_BYTES = 64 * 1024;

/** An abbreviated or full commit sha — never a ref name or an option. */
const SHA_RE = /^[0-9a-f]{7,40}$/i;

/**
 * Normalize a repo-relative posix path for a blob read, or `null` when it is
 * unsafe: absolute, NUL / backslash, leading `-` (option injection), any `..`
 * or `.git` segment. `./` and empty segments are dropped.
 */
function safeBlobPath(path: string): string | null {
  if (!path || path.includes('\0') || path.includes('\\')) return null;
  if (path.startsWith('/') || path.startsWith('-')) return null;
  const segments = path.split('/').filter((s) => s.length > 0 && s !== '.');
  if (segments.length === 0) return null;
  for (const s of segments) {
    if (s === '..' || s.toLowerCase() === '.git') return null;
  }
  const rel = segments.join('/');
  return rel.startsWith('-') ? null : rel;
}

function parseBlamePorcelain(raw: string): BlameLine[] {
  const out: BlameLine[] = [];
  const lines = raw.split('\n');
  let sha = '';
  let author = '';
  let date = '';
  let summary = '';
  let lineNo = 0;
  for (const line of lines) {
    const header = line.match(/^([0-9a-f]{40})\s+\d+\s+(\d+)/);
    if (header) {
      sha = header[1]!;
      lineNo = Number(header[2]);
    } else if (line.startsWith('author ')) author = line.slice(7);
    else if (line.startsWith('author-time '))
      date = new Date(Number(line.slice(12)) * 1000).toISOString();
    else if (line.startsWith('summary ')) summary = line.slice(8);
    else if (line.startsWith('\t')) {
      out.push({ line: lineNo, sha, author, date, summary });
    }
  }
  return out;
}
