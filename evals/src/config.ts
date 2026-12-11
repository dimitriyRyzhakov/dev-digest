/**
 * All tunables in one place. No logic here — just the knobs the rest of the package reads.
 * Nothing in this module imports from another src module (it is the bottom of the dependency
 * graph): config knows nothing of runtime, scoring, or the SDK.
 */

// --- Models -----------------------------------------------------------------
// Cheap model under test by default; the judge is also Haiku (newer generation) to keep judging cheap.
export const EVAL_MODEL = process.env.EVAL_MODEL ?? "claude-haiku-4-5";
export const EVAL_JUDGE_MODEL = process.env.EVAL_JUDGE_MODEL ?? "claude-haiku-5-5";
export const MAX_TURNS = Number(process.env.EVAL_MAX_TURNS ?? "8");
// Output-token caps for direct OpenRouter calls. Without max_tokens OpenRouter reserves the model's
// full output window (64k for Haiku 4.5) against the key's credit on every request, so a nearly
// spent key starts failing with 402 long before it is empty. A verdict is small JSON; a skill
// answer is a test file or two.
export const MAX_OUTPUT_TOKENS = Number(process.env.EVAL_MAX_OUTPUT_TOKENS ?? "8192");
export const JUDGE_MAX_OUTPUT_TOKENS = Number(process.env.EVAL_JUDGE_MAX_OUTPUT_TOKENS ?? "2048");

// --- Configuration tag ------------------------------------------------------
// "candidate" = artifact injected (normal). "baseline" = no artifact (benchmark lift baseline).
export const EVAL_CONFIG = process.env.EVAL_CONFIG ?? "candidate";
export const IS_BASELINE = EVAL_CONFIG === "baseline";

// --- Scoring / statistics thresholds ---------------------------------------
export const DEFAULT_THRESHOLD = 0.6; // judge score gate for a quality case
export const FLAKY_LOW = 0.2; // pass rate strictly inside (20%, 80%) is "flaky"
export const FLAKY_HIGH = 0.8;
export const COST_REGRESSION_RATIO = 1.25; // candidate mean tokens > 125% of baseline

// --- Tool allow-lists -------------------------------------------------------
// Subagent-spawning tool name varies by harness; count both.
export const SPAWN_TOOLS = new Set(["Task", "Agent"]);
// workflowTask runs against the LIVE repo — keep this read-only. Enforced by
// permissionMode "dontAsk" (only allowedTools run) plus DISALLOWED_TOOLS below.
export const WORKFLOW_ALLOWED_TOOLS = ["Read", "Grep", "Glob", "Task", "Agent", "Skill"];
// Never available to a model under test, whatever a case or agent definition asks for.
export const DISALLOWED_TOOLS = ["Bash", "Write", "Edit", "MultiEdit", "NotebookEdit", "WebFetch", "WebSearch"] as const;

// --- Output verbosity -------------------------------------------------------
// Set EVAL_QUIET to suppress per-run trace/verdict spam during multi-run aggregation.
export const QUIET = Boolean(process.env.EVAL_QUIET);
