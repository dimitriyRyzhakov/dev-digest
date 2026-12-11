---
name: unit-testing
description: "Rules for hermetic unit tests (*.test.ts / *.test.tsx, NOT *.it.test.ts) in server/, reviewer-core/ and client/ — fixed clock, cleanup after each test, mock only I/O boundaries, LLM via a fake provider, no snapshots of dynamic output, an expected-behaviour comment before every assertion. TRIGGER when writing, reviewing or fixing a *.test.ts(x) file. Does NOT cover integration tests (*.it.test.ts, real Postgres) or RTL query style (use react-testing-library)."
---

# Unit Testing Rules

Applies to every plain `*.test.ts` / `*.test.tsx` file. These tests are **hermetic**: no Docker, no
network, no real clock, no shared state between tests. Integration tests (`*.it.test.ts`) follow
different rules and are out of scope here.

---

## 1. Fixed clock

Time-dependent code runs against fake timers pinned to a fixed date. Never read the real clock or
real randomness in a test body — use seeded, deterministic ids from fixtures.

```ts
// ✅
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
});

const run = makeRun({ id: 'run-0001' }); // deterministic fixture id
```

```ts
// ❌
const startedAt = Date.now();
const createdAt = new Date();
const id = `run-${Math.random()}`;
```

## 2. Cleanup after each test

Every fake timer, mock, spy or opened resource has a matching `afterEach` / `afterAll`. No state
leaks from one test into the next.

```ts
// ✅
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
```

```ts
// ❌ spy installed, never restored — the next test sees the stub
vi.spyOn(console, 'error').mockImplementation(() => {});
```

## 3. Mock only I/O boundaries

Prefer real objects. Replace only what crosses a process boundary: network, clock, LLM, filesystem,
browser APIs, adapters that are not implemented yet. Never mock the unit under test itself.

```ts
// ✅ real service, fake adapters at its seams
const service = new ReviewService({ llm: new MockLLMProvider(), git: new MockGitClient() });
```

```ts
// ❌ mocking the thing being tested proves nothing
vi.spyOn(service, 'buildPrompt').mockReturnValue('prompt');
```

## 4. LLM via a fake provider

Inject a test double at the `LLMProvider` interface — never call a real model. Existing doubles:

- `MockLLMProvider` — `server/src/adapters/mocks.ts` (fixture-driven, records `calls`).
- Inline `LLMProvider` object literal — see `reviewer-core/test/run.test.ts`.

Assert on the **parsed structure** (fields, types, counts), never on raw text or exact
model-generated strings. Prompt quality belongs in the eval harness, not in vitest.

```ts
// ✅
const llm = new MockLLMProvider('openai', { structured: reviewFixture });
const result = await reviewPullRequest({ systemPrompt: 's', model: 'm', diff, llm });
// review returns one finding per fixture comment, each with a file and severity
expect(result.findings).toHaveLength(2);
expect(result.findings[0]).toMatchObject({ file: expect.any(String), severity: expect.any(String) });
```

```ts
// ❌
expect(result.summary).toBe('This PR looks good overall, but consider...');
```

## 5. No snapshots of dynamic output

Do not use `toMatchSnapshot()` / `toMatchInlineSnapshot()` for anything containing LLM text,
timestamps or generated ids. Use `toMatchObject()` with `expect.any(...)` for the dynamic parts.

```ts
// ✅
// a created run carries an id, the fixed start time and status "queued"
expect(run).toMatchObject({
  id: expect.any(String),
  startedAt: '2026-01-01T00:00:00.000Z',
  status: 'queued',
});
```

```ts
// ❌
expect(run).toMatchSnapshot();
```

## 6. Expected-behaviour comment before every assertion

Before each `expect`, write a comment stating the behavioural contract being checked. This stops
tautological tests that only mirror current behaviour. If the contract is unclear, do not assert —
leave a TODO instead.

```ts
// ✅
// creating two users with the same email must fail
await expect(service.create({ email: 'a@x.dev' })).rejects.toThrow(ConflictError);

// TODO: contract unclear — skipping assertion
```

```ts
// ❌ no stated contract — asserts whatever the code happens to return today
expect(service.normalize(input)).toEqual(service.normalize(input));
```

---

## Checklist

- [ ] File is `*.test.ts(x)` and hermetic — no Docker, network or real clock.
- [ ] Fake timers with a fixed `setSystemTime`; no `Date.now()` / `new Date()` / `Math.random()` in test bodies.
- [ ] Every timer / mock / spy / resource restored in `afterEach` / `afterAll`.
- [ ] Only I/O boundaries mocked; unit under test is real.
- [ ] LLM is a fake `LLMProvider`; assertions on parsed structure, not text.
- [ ] No snapshots of LLM text, timestamps or ids.
- [ ] Each assertion has an expected-behaviour comment above it (or a `TODO: contract unclear`).
