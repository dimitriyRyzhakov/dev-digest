---
type: regex
name: fixed-clock
pattern: '^(?=[\s\S]*vi\.useFakeTimers\()(?=[\s\S]*vi\.setSystemTime\()'
match: contains
target:
  source: file
  path: session.test.ts
weight: 1
---

The tests pin the clock with vi.useFakeTimers() plus vi.setSystemTime(<fixed date>).
