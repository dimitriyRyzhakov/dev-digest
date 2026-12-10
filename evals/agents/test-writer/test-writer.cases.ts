import type { AgentCase } from "../../src/index.js";
import { fixtureReader } from "../../src/index.js";

const fx = fixtureReader(import.meta.url);

// The agent runs with its read-only tools only (Write/Edit/Bash are always disallowed under
// eval), so the source is inlined and the test file must come back in the reply.
const STALE_REVIEW_PROMPT =
  "Write vitest unit tests for isReviewStale below. Reply with the complete test file in one ts code block; " +
  "do not create or edit any files.\n\n" +
  "```ts\n// server/src/modules/reviews/stale-review.ts\n" +
  fx("stale-review.ts") +
  "```";

export const cases: AgentCase[] = [
  {
    name: "isReviewStale tests pin the clock, restore it, keep the SUT real, open with a Covers block",
    kind: "quality",
    prompt: STALE_REVIEW_PROMPT,
    practices: [
      "Calls vi.useFakeTimers() and sets a fixed date with vi.setSystemTime(...)",
      "Restores real timers in afterEach with vi.useRealTimers()",
      "Does not mock or stub isReviewStale itself",
      "The test file starts with a `// Covers:` comment block",
    ],
    threshold: 0.75,
    maxTurns: 12,
  },
];
