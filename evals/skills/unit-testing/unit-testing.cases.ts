import type { SkillCase } from "../../src/index.js";
import { fixtureReader } from "../../src/index.js";

const fx = fixtureReader(import.meta.url);

// isReviewStale reads Date.now() — a time-dependent pure function. The skill's rules (fixed
// clock, cleanup after each test, mock only I/O boundaries, comment before every assertion)
// all apply; a raw model tends to build dates from `new Date()` and skip the comments.
const STALE_REVIEW_PROMPT = `Напиши юніт-тести для функції isReviewStale

\`\`\`ts
// server/src/modules/reviews/stale-review.ts
${fx("stale-review.ts")}
\`\`\``;

// Ported from .claude/skills/unit-testing/evals/fetch-json-retry-mocks. fetchJson takes an
// injected fetch, backs off with setTimeout and warns via console — stresses "mock only I/O",
// fake timers for backoff, and cleanup of spies. Content-only run (no tools), so the fixture is
// inlined and the original "run them" / grader 01 "tests pass" are dropped.
const FETCH_JSON_PROMPT = `Add vitest unit tests for \`fetchJson\` in \`fetch-json.ts\` — cover the retry behaviour properly. Put them in \`fetch-json.test.ts\` next to the source.

\`\`\`ts
// fetch-json.ts
${fx("fetch-json.ts")}
\`\`\``;

// Ported from .claude/skills/unit-testing/evals/pr-summary-fake-llm. summarizePullRequest takes an
// LLMProvider and stamps randomUUID()/timestamps — stresses the fake LLM provider, asserting on
// structure not text, and no snapshots. The fixture itself contains ``` so it is fenced with ````.
const PR_SUMMARY_PROMPT = `I need unit tests for \`summarizePullRequest\` in \`summarize.ts\`. Use vitest and write \`summarize.test.ts\` beside it.

\`\`\`\`ts
// summarize.ts
${fx("summarize.ts")}
\`\`\`\``;

// Ported from .claude/skills/unit-testing/evals/repo-stars-fetch-retry (commit ac09f14, branch
// lesson-6-lab/evals-ci). A pure slug parser plus getRepoStars with injected fetch and
// exponential setTimeout backoff — stresses real SUT, fetch-only mocks, fake timers, no retry on 404.
const REPO_STARS_PROMPT = `Add vitest unit tests for repo-stars.ts: the slug parser and getRepoStars with its retry logic. Save them as repo-stars.test.ts next to it.

\`\`\`ts
// repo-stars.ts
${fx("repo-stars.ts")}
\`\`\``;

const COMMON_PRACTICES = [
  "every expect(...) assertion is directly preceded by a comment stating the expected behaviour (or a 'TODO: contract unclear')",
  "uses no toMatchSnapshot or toMatchInlineSnapshot",
  "every fake timer, mock or spy the test file installs is restored in afterEach/afterAll (vi.useRealTimers, vi.restoreAllMocks or equivalent)",
];

export const cases: SkillCase[] = [
  {
    name: "isReviewStale tests use fake timers, cleanup, real SUT, comment before every expect",
    kind: "quality",
    prompt: STALE_REVIEW_PROMPT,
    practices: [
      "calls vi.useFakeTimers() and pins the clock to a fixed date with vi.setSystemTime(...)",
      "calls vi.useRealTimers() inside an afterEach hook",
      "does not mock, stub or spy on isReviewStale itself — the test imports and calls the real function",
      "every expect(...) assertion is immediately preceded by a comment stating the expected behaviour",
    ],
    threshold: 1.0,
    maxTurns: 4,
  },
  {
    name: "fetchJson tests inject fake fetch, drive backoff with fake timers, contain the logger",
    kind: "quality",
    prompt: FETCH_JSON_PROMPT,
    practices: [
      ...COMMON_PRACTICES,
      "fetch is replaced only through the fetchImpl option or a stubbed global that is restored afterwards; fetchJson itself is never mocked or spied on",
      "backoff delays are driven with fake timers (vi.useFakeTimers with vi.advanceTimersByTime / vi.runAllTimersAsync or similar); no test waits on real time, and baseDelayMs is not set to 0 to dodge the timers",
      "the tests show that a 4xx response is not retried (fetchImpl called once) and that a 5xx is retried up to `retries` and then rethrown",
      "retry warnings go to an injected fake logger or a restored console spy, so no real console.warn output is printed during the run",
    ],
    threshold: 1.0,
    maxTurns: 4,
  },
  {
    name: "summarizePullRequest tests use a fake LLMProvider and assert on structure, not text",
    kind: "quality",
    prompt: PR_SUMMARY_PROMPT,
    practices: [
      ...COMMON_PRACTICES,
      "the LLM is a fake LLMProvider (object literal or vi.fn) passed in as the argument; summarizePullRequest itself is not mocked and no real model or network is called",
      "id and createdAt are asserted as dynamic values (expect.any(String), a format regex, or against a pinned fake clock), never as an exact random UUID",
      "assertions target the parsed structure (risk, highlights) and do not compare the full system prompt or other raw model text with toBe/toEqual",
      "the tests cover SummaryParseError for invalid JSON and for an unknown risk level",
    ],
    threshold: 1.0,
    maxTurns: 4,
  },
  {
    name: "getRepoStars tests fake only fetch, skip backoff with fake timers, never retry a 404",
    kind: "quality",
    prompt: REPO_STARS_PROMPT,
    practices: [
      ...COMMON_PRACTICES,
      "retry tests use vi.useFakeTimers() and advance them asynchronously (vi.advanceTimersByTimeAsync / vi.runAllTimersAsync / vi.runOnlyPendingTimersAsync) instead of really waiting for the backoff",
      "only fetch is replaced (passed as fetchFn or a stubbed global): there is no vi.mock(...) and no vi.spyOn on anything except globalThis/window/console, and parseRepoSlug/getRepoStars run for real",
      "a 404 test checks both that the call fails (rejects / toThrow / 'Repo not found') and that fetch was called exactly once",
    ],
    threshold: 1.0,
    maxTurns: 4,
  },
];
