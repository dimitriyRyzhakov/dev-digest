# unit-testing skill — evals

Test cases that check whether the `unit-testing` skill changes how an agent writes
hermetic vitest tests. Each case hands the agent one small source file and asks for a
`*.test.ts`; the graders check the result against the skill's rules.

## Layout

```
evals/
├── README.md
├── run-vitest.sh        # runs vitest in any dir (borrows reviewer-core/node_modules)
├── run-regex-graders.mjs # runs a case's `type: regex` graders on an outputs dir → JSON
├── check-rules.py       # extra metrics (expect counts, spies, test count) → JSON
└── <case-name>/         # one folder per case, `claude plugin eval` format
    ├── prompt.md        # run settings + the user prompt
    ├── case.yaml        # name + expected outcome (human-readable)
    ├── place-files.sh   # copies files/ into the run dir (CLI scaffold)
    ├── files/           # the fixture source — no hints, no comments
    └── graders/NN-*.md  # one assertion per file
```

| Case | Fixture | Skill rules it stresses |
|------|---------|-------------------------|
| `session-expiry-fixed-clock` | `session.ts` — `Date.now()`, `new Date()`, `Math.random()` | fixed clock, no real clock/random, dynamic id by shape |
| `fetch-json-retry-mocks` | `fetch-json.ts` — injected `fetch`, exponential backoff via `setTimeout`, `console.warn` | mock only I/O, fake timers for backoff, cleanup of spies |
| `pr-summary-fake-llm` | `summarize.ts` — `LLMProvider`, `randomUUID()`, timestamps | fake LLM provider, structure not text, no snapshots |

Graders `01`–`04` are shared by every case (tests pass, comment before every `expect`,
no snapshots, cleanup); `05`–`08` are case-specific.

## Graders: regex vs LLM judge

A rule a pattern can decide is a `type: regex` grader that reads the generated test file
(`target: {source: file, path: <name>.test.ts}`) — deterministic and free. Everything that
needs judgement (does it pass, what is mocked, which contract is covered) is `type: llm`.

| Grader | session-expiry | fetch-json | pr-summary |
|---|---|---|---|
| 01 tests pass | llm | llm | llm |
| 02 comment before every `expect` | **regex** | **regex** | **regex** |
| 03 no snapshots | **regex** | **regex** | **regex** |
| 04 cleanup after each | llm | llm | llm |
| 05 | **regex** fixed clock | llm only I/O mocked | llm fake LLM provider |
| 06 | **regex** no real clock / random | **regex** fake timers for backoff | llm dynamic id / createdAt |
| 07 | llm expiry boundary | llm retry semantics | llm structure not text |
| 08 | llm random id by shape | llm logger contained | llm parse errors |

Regex graders: 9 of 24. Run them locally without the CLI:

```bash
node .claude/skills/unit-testing/evals/run-regex-graders.mjs \
  .claude/skills/unit-testing/evals/<case> <outputs-dir>
```

## Running

**With skill-creator (manual, with/without comparison).** Ask Claude to "run the
unit-testing evals with skill-creator". Results go to
`../../unit-testing-workspace/iteration-N/<case>/{with_skill,without_skill}/outputs/`.

**Check one run by hand:**

```bash
.claude/skills/unit-testing/evals/run-vitest.sh <outputs-dir>
.claude/skills/unit-testing/evals/check-rules.py <outputs-dir>
```

**With the Claude Code CLI** (real, billed runs; runs each case with and without the skill):

```bash
cd .claude/skills/unit-testing && claude plugin eval . --allow-tools Write,Edit,Bash --scaffold
```

## Adding a case

1. Copy an existing case folder, rename it (lowercase-with-hyphens).
2. Replace `files/` with the new fixture. Keep it free of comments that hint at how to test it.
3. Update `name` in `case.yaml`, the prompt + `Input files:` line in `prompt.md`.
4. Keep graders `01`–`04`; rewrite `05`+ for what this fixture specifically stresses.
   A good grader fails for a plain baseline run and passes when the skill is followed.
