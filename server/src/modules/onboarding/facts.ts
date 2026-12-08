import { ONBOARDING_LIMITS } from './constants.js';
import {
  COMPOSE_NAMES,
  MAKEFILE_NAMES,
  normalizePath,
  type KeyFile,
  type PackageManager,
  type TourFacts,
} from './domain.js';

/**
 * Deterministic tour facts parsed from repository files (M5 onboarding, AC-12).
 * Pure: strings in, values out. The input is author-controlled, so every
 * parser works line by line on clipped lines with anchored, bounded patterns
 * (server/INSIGHTS 2026-11-28, ReDoS). Kept import-clean by hand: only
 * `./constants.js` (lint:arch does not check this file name).
 */

export type { PackageManager };

/** A name we are willing to show / match as a script, Make target or compose service. */
const NAME_RE = /^[A-Za-z0-9_][A-Za-z0-9_.:@/-]{0,79}$/;

function clippedLines(text: string): string[] {
  return text.split('\n').map((l) => (l.length > ONBOARDING_LIMITS.maxLineChars ? '' : l.replace(/\r$/, '')));
}

/** `scripts` of a package.json (name → command), in file order. `{}` on any parse problem. */
export function parsePackageScripts(text: string): Record<string, string> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== 'object') return {};
  const scripts = (parsed as { scripts?: unknown }).scripts;
  if (!scripts || typeof scripts !== 'object' || Array.isArray(scripts)) return {};
  const out: Record<string, string> = {};
  let n = 0;
  for (const [name, cmd] of Object.entries(scripts as Record<string, unknown>)) {
    if (n >= ONBOARDING_LIMITS.namesPerFile) break;
    if (typeof cmd !== 'string' || !NAME_RE.test(name)) continue;
    out[name] = cmd.slice(0, ONBOARDING_LIMITS.commandChars);
    n += 1;
  }
  return out;
}

/** Dependency names of a package.json (dependencies + devDependencies). */
export function parsePackageDeps(text: string): string[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  if (!parsed || typeof parsed !== 'object') return [];
  const out: string[] = [];
  for (const key of ['dependencies', 'devDependencies']) {
    const deps = (parsed as Record<string, unknown>)[key];
    if (!deps || typeof deps !== 'object' || Array.isArray(deps)) continue;
    out.push(...Object.keys(deps as Record<string, unknown>));
  }
  return out;
}

const MAKE_TARGET_RE = /^([A-Za-z0-9_][A-Za-z0-9_.\/-]{0,79})[ \t]*:(?![=:])/;

/** Explicit Make targets (no pattern rules, no `.PHONY`-style specials), in file order. */
export function parseMakeTargets(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const line of clippedLines(text)) {
    if (out.length >= ONBOARDING_LIMITS.namesPerFile) break;
    const m = MAKE_TARGET_RE.exec(line);
    if (!m) continue;
    const name = m[1]!;
    if (seen.has(name)) continue;
    seen.add(name);
    out.push(name);
  }
  return out;
}

const COMPOSE_KEY_RE = /^( +)([A-Za-z0-9][A-Za-z0-9_.-]{0,62})[ \t]*:[ \t]*(#.*)?$/;

/**
 * Service names under the top-level `services:` key of a compose file, in file
 * order. Line-based: the first indented key under `services:` sets the indent;
 * keys at exactly that indent are services; the next column-0 key ends the block.
 */
export function parseComposeServices(text: string): string[] {
  const out: string[] = [];
  let inServices = false;
  let indent = -1;
  for (const line of clippedLines(text)) {
    if (out.length >= ONBOARDING_LIMITS.namesPerFile) break;
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    const top = !line.startsWith(' ') && !line.startsWith('\t');
    if (top) {
      inServices = /^services[ \t]*:[ \t]*(#.*)?$/.test(line);
      indent = -1;
      continue;
    }
    if (!inServices) continue;
    const m = COMPOSE_KEY_RE.exec(line);
    if (!m) continue;
    const width = m[1]!.length;
    if (indent === -1) indent = width;
    if (width === indent) out.push(m[2]!);
  }
  return out;
}

function basename(path: string): string {
  const i = path.lastIndexOf('/');
  return i === -1 ? path : path.slice(i + 1);
}

function depth(path: string): number {
  return path.split('/').length;
}

/** Lockfile name → manager; checked in this order inside one folder. */
const LOCKFILES: Array<[string, PackageManager]> = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['package-lock.json', 'npm'],
  ['npm-shrinkwrap.json', 'npm'],
];

/**
 * Package manager of the package in `dir` ('' = root): the first lockfile in
 * that folder, else in the nearest ancestor folder, else npm. Repos without a
 * workspace keep one lockfile per package (pnpm in one, npm in another).
 */
export function detectPackageManagerFor(paths: Set<string>, dir: string): PackageManager {
  let d = dir;
  for (;;) {
    for (const [name, manager] of LOCKFILES) if (paths.has(d === '' ? name : `${d}/${name}`)) return manager;
    if (d === '') return 'npm';
    const slash = d.lastIndexOf('/');
    d = slash === -1 ? '' : d.slice(0, slash);
  }
}

/** Root-or-shallow file name → stack label. */
const FILE_STACK: Array<[string, string]> = [
  ['package.json', 'Node.js'],
  ['tsconfig.json', 'TypeScript'],
  ['pyproject.toml', 'Python'],
  ['requirements.txt', 'Python'],
  ['go.mod', 'Go'],
  ['Cargo.toml', 'Rust'],
  ['Gemfile', 'Ruby'],
  ['pom.xml', 'Java (Maven)'],
  ['build.gradle', 'JVM (Gradle)'],
  ['build.gradle.kts', 'JVM (Gradle)'],
  ['composer.json', 'PHP'],
  ['Dockerfile', 'Docker'],
  ['docker-compose.yml', 'Docker Compose'],
  ['docker-compose.yaml', 'Docker Compose'],
  ['compose.yml', 'Docker Compose'],
  ['compose.yaml', 'Docker Compose'],
];

/** npm dependency → stack label. */
const DEP_STACK: Array<[string, string]> = [
  ['next', 'Next.js'],
  ['react', 'React'],
  ['vue', 'Vue'],
  ['svelte', 'Svelte'],
  ['@angular/core', 'Angular'],
  ['fastify', 'Fastify'],
  ['express', 'Express'],
  ['@nestjs/core', 'NestJS'],
  ['koa', 'Koa'],
  ['hono', 'Hono'],
  ['drizzle-orm', 'Drizzle ORM'],
  ['@prisma/client', 'Prisma'],
  ['typeorm', 'TypeORM'],
  ['zod', 'Zod'],
  ['vite', 'Vite'],
  ['vitest', 'Vitest'],
  ['jest', 'Jest'],
  ['tailwindcss', 'Tailwind CSS'],
];

/**
 * Stack labels from shallow file names (≤ manifestDepth segments) and npm
 * dependencies of the sent package.json files. Fixed table order, no duplicates.
 */
export function detectStack(paths: string[], packageDeps: string[]): string[] {
  const names = new Set(
    paths.filter((p) => depth(p) <= ONBOARDING_LIMITS.manifestDepth).map(basename),
  );
  const deps = new Set(packageDeps);
  const out: string[] = [];
  const add = (label: string) => {
    if (!out.includes(label)) out.push(label);
  };
  for (const [file, label] of FILE_STACK) if (names.has(file)) add(label);
  for (const [dep, label] of DEP_STACK) if (deps.has(dep)) add(label);
  return out;
}

/** Top-level folders (`src/`), sorted, capped. */
export function topLevel(paths: string[]): string[] {
  const folders = new Set<string>();
  for (const p of paths) {
    const i = p.indexOf('/');
    if (i > 0) {
      const folder = p.slice(0, i);
      if (normalizePath(folder) === folder) folders.add(`${folder}/`);
    }
  }
  return [...folders].sort().slice(0, ONBOARDING_LIMITS.topLevelFolders);
}

/** A path that is safe to list in the facts (no control chars, no secrets, canonical). */
function listable(path: string): boolean {
  return normalizePath(path) === path;
}

const ENDPOINT_MAX_CHARS = 120;

/**
 * All deterministic tour facts (AC-12). Scripts / targets / services come
 * from the SENT (already capped) key files, so a command is only ever backed
 * by text the model saw.
 */
export function buildFacts(input: {
  allFiles: string[];
  keyFiles: KeyFile[];
  rankedFiles: string[];
  criticalChains: string[][];
  endpoints: Array<{ file: string; endpoints: string[] }>;
}): TourFacts {
  const deps: string[] = [];
  const scripts: TourFacts['scripts'] = [];
  const makeTargets: TourFacts['makeTargets'] = [];
  const composeServices: TourFacts['composeServices'] = [];
  const packageManagers: TourFacts['packageManagers'] = [];
  const pathSet = new Set(input.allFiles);
  for (const f of input.keyFiles) {
    const base = basename(f.path);
    if (base === 'package.json') {
      const dir = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '';
      packageManagers.push({ dir, manager: detectPackageManagerFor(pathSet, dir) });
      scripts.push({ file: f.path, scripts: parsePackageScripts(f.content) });
      deps.push(...parsePackageDeps(f.content));
    } else if (MAKEFILE_NAMES.has(base)) {
      makeTargets.push({ file: f.path, targets: parseMakeTargets(f.content) });
    } else if (COMPOSE_NAMES.has(base)) {
      composeServices.push({ file: f.path, services: parseComposeServices(f.content) });
    }
  }
  return {
    stack: detectStack(input.allFiles, deps),
    packageManager: detectPackageManagerFor(pathSet, ''),
    packageManagers,
    topLevel: topLevel(input.allFiles),
    endpoints: input.endpoints
      .filter((e) => listable(e.file))
      .slice(0, ONBOARDING_LIMITS.endpointFiles)
      .map((e) => ({
        file: e.file,
        endpoints: e.endpoints
          .slice(0, ONBOARDING_LIMITS.endpointsPerFile)
          // Slice before the regex: endpoint text is author-controlled (server/INSIGHTS 2026-11-28).
          // eslint-disable-next-line no-control-regex
          .map((x) => x.slice(0, ENDPOINT_MAX_CHARS).replace(/[\x00-\x1f\x7f]+/g, ' ')),
      })),
    rankedFiles: input.rankedFiles.filter(listable).slice(0, ONBOARDING_LIMITS.rankedFacts),
    criticalChains: input.criticalChains
      .map((chain) => chain.filter(listable))
      .filter((chain) => chain.length > 0)
      .slice(0, ONBOARDING_LIMITS.criticalChains),
    scripts,
    makeTargets,
    composeServices,
  };
}
