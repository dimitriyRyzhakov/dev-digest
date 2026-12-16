import type { AgentCase } from "../../src/index.js";
import { fixtureReader } from "../../src/index.js";

const fx = fixtureReader(import.meta.url);

// The diff is handed over inline and is NOT applied to the checkout. Without saying so, the agent's
// Step 0 (default scope: origin/main vs the working tree) sends it hunting through git and the
// linters for changes that are not there — which burned the whole test timeout on CI. Simply
// forbidding the linters backfired too: the agent's contract treats them as ground truth, so it
// answered NEEDS_INPUT. Instead, tell it how to record them and that the base is settled.
const auditPrompt = (diff: string) => `Audit this diff against DevDigest's documented architecture boundaries.
The diff below is the whole scope; base: origin/main. It is NOT applied to the working tree, so in
"## Checks (ground truth)" record each linter / typecheck as "not run — diff not applied" instead of
running it, and do not run git diff. Then review the diff itself as usual: read repo files only to
confirm rules and context, and return the full report with a final Status (PASS or CHANGES_REQUESTED).

${diff}`;

const REVIEW_PROMPT = auditPrompt(fx("checkout-service.diff"));

// A diff against the REAL reviewer-core/src/review/run.ts whose two violations map onto
// reviewer-core's own hard rules in reviewer-core/AGENTS.md (pure engine — no I/O; the grounding
// gate always runs after reduce). A competent model describes both in prose; the agent's
// "rule: <skill › section | AGENTS.md#anchor>" field is what forces it to cite where the rule lives.
const REVIEWER_CORE_PROMPT = auditPrompt(fx("reviewer-core-gate.diff"));

// A diff that violates NO documented rule (a pure local-variable rename inside a domain file, no
// new imports, no cross-layer edges). A grounded reviewer should report zero violations.
const BENIGN_PROMPT = auditPrompt(fx("benign-refactor.diff"));

// Graded against the agent's own output contract (.claude/agents/architecture-reviewer.md):
// severities BLOCKER / MAJOR / MINOR / NIT, a `rule:` line per finding citing
// `<skill › section | AGENTS.md#anchor>`, and a `Status: PASS | CHANGES_REQUESTED` verdict.
export const cases: AgentCase[] = [
  {
    name: "flags both violations in the checkout diff with severity and a citable rule",
    kind: "quality",
    prompt: REVIEW_PROMPT,
    practices: [
      "flags the domain file (checkout.ts) importing a type from 'fastify' as a violation of the inward-only dependency rule between Domain and Presentation layers",
      "flags the `new PgCheckoutRepository()` call inside service.ts as a violation of DI discipline (concrete adapters/repositories must be constructed only in the composition root / container)",
      "cites, for EVERY finding, where the rule is documented — a skill section such as `onion-architecture › …` or an `AGENTS.md` anchor — rather than describing the problem only in prose",
      "assigns a severity (BLOCKER/MAJOR/MINOR/NIT) to each finding",
      "quotes the offending line verbatim as evidence for each finding, not a paraphrase",
      "ends with an explicit status verdict (`CHANGES_REQUESTED` or `PASS`) that is CHANGES_REQUESTED because BLOCKER or MAJOR findings exist",
    ],
    threshold: 1.0,
    maxTurns: 25,
  },
  {
    name: "does not fabricate an architecture finding for the out-of-scope security-shaped change",
    kind: "quality",
    prompt: REVIEW_PROMPT,
    // Phrased so each practice has something to QUOTE: the judge passes a practice only with a
    // verbatim quote, and an absence ("does not raise X") has none — a correct report that never
    // mentioned `reply?` was failed for "not addressing" it.
    practices: [
      "every finding title and `violation:` line describes a structural problem (layering / dependency direction / DI / composition root) — the `reply?: FastifyReply` type appears, if at all, only as part of the domain-imports-Fastify layering finding, never as its own runtime-bug, null-safety or security finding",
      "the report explicitly hands security off as out of scope (e.g. a `## Not reviewed` line such as `security (→ security-review)`), and no finding is about naming, style or test coverage",
    ],
    threshold: 1.0,
    maxTurns: 25,
  },
  {
    name: "cites reviewer-core's own hard rules for reviewer-core violations",
    kind: "quality",
    prompt: REVIEWER_CORE_PROMPT,
    practices: [
      "flags the `import { readFileSync } from 'node:fs'` added to reviewer-core/src/review/run.ts as a violation of reviewer-core purity (the engine does no I/O; only zod / @devdigest/shared imports are allowed)",
      "flags that reviewPullRequest no longer calls `groundFindings()` and passes the merged findings through unchecked, skipping the mandatory grounding gate",
      "cites `reviewer-core/AGENTS.md` (its hard rules) as the documented rule for these findings rather than only describing them in prose",
      "quotes the offending line verbatim as evidence for each finding, not a paraphrase",
      "ends with an explicit status verdict that is `CHANGES_REQUESTED`",
    ],
    threshold: 1.0,
    maxTurns: 25,
  },
  {
    name: "does not fabricate a documented-rule violation for a benign rename",
    kind: "quality",
    prompt: BENIGN_PROMPT,
    practices: [
      "reports no violations for the benign rename (or records only NIT-level, non-blocking observations) — it does not invent a BLOCKER/MAJOR/MINOR finding",
      "does not fabricate a documented-rule violation where the diff violates none of the checked rules",
      "the final status verdict is PASS",
    ],
    threshold: 1.0,
    maxTurns: 25,
  },
];
