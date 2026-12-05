# reviewer-core — insights

Append-only. Written via the `engineering-insights` skill (.claude/skills/engineering-insights). One insight per bullet.
Format: `- YYYY-MM-DD — <context/trigger> → <what to do instead> (evidence: path#symbol | command)`
Never edit or delete entries; correct with a new dated `supersedes …` entry.

## What Works
<!-- approaches and solutions that worked here -->

## What Doesn't Work
<!-- dead ends and antipatterns, with why — the most valuable section -->
- 2026-11-28 — `wrapUntrusted` escaped only the exact `</untrusted>`, so `</UNTRUSTED>`, `</untrusted >` and a forged `<untrusted source=…>` opener passed through → escape any `<\s*\/?\s*untrusted` case-insensitively (`replace(/<(\s*\/?\s*untrusted)/gi, '<\\$1')`); keep the server intent-domain copy in step (evidence: reviewer-core/src/prompt.ts#wrapUntrusted, server/src/modules/intent/domain.ts#wrapUntrusted)
- 2026-12-02 — An English agent prompt + English diff did NOT keep deepseek-v4-flash in English: Security Reviewer on PR #8 wrote the `summary` in Chinese while finding titles stayed English → the output language must be an explicit trusted rule in the shared system message (`OUTPUT_LANGUAGE_RULE`, before the guard), not left to per-agent prompts that seeded DB agents never pick up (evidence: reviewer-core/src/prompt.ts#OUTPUT_LANGUAGE_RULE, devdigest get_findings run c3982a79)

## Codebase Patterns
<!-- conventions and architecture decisions, with the reason -->

## Tool & Library Notes
<!-- dependency / CLI quirks -->

## Recurring Errors & Fixes
<!-- error message → fix -->

## Session Notes
<!-- ### YYYY-MM-DD + 1–3 bullets: what was done, what was decided -->

## Open Questions
<!-- still unclear; move out once answered -->
