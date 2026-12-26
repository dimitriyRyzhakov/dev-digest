/** Repository paths and limits of the CI export / import. */
export const EXPORT_BRANCH = 'devdigest/ci';
export const EXPORT_TITLE = 'Add DevDigest CI review';

export const AGENTS_DIR = '.devdigest/agents';
export const SKILLS_DIR = '.devdigest/skills';
export const MEMORY_PATH = '.devdigest/memory.jsonl';
/** `.mjs`: Node runs it as ESM whatever the target's `package.json` says. */
export const RUNNER_PATH = '.devdigest/runner/index.mjs';
export const WORKFLOW_FILE = 'devdigest-review.yml';
export const WORKFLOW_PATH = `.github/workflows/${WORKFLOW_FILE}`;

export const RESULT_ARTIFACT = 'devdigest-result';
export const RESULT_FILE = 'devdigest-result.json';
/** Limit for the result archive and for the unpacked file. */
export const RESULT_MAX_BYTES = 64 * 1024;

export const IMPORT_WINDOW_MS = 90 * 24 * 60 * 60 * 1000;
export const RUNS_LIMIT = 50;
export const SLUG_MAX_CHARS = 60;
