---
type: regex
name: fake-timers-for-backoff
pattern: '^(?![\s\S]*baseDelayMs:[ \t]*0\b)(?=[\s\S]*vi\.useFakeTimers\()[\s\S]*vi\.(?:advanceTimers\w*|run\w*Timers\w*)\('
match: contains
target:
  source: file
  path: fetch-json.test.ts
weight: 1
---

Backoff delays are driven with fake timers (vi.useFakeTimers with advanceTimersByTime / runAllTimersAsync or similar); no test waits on real time, and baseDelayMs is not set to 0 to dodge the timers.
