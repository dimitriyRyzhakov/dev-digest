---
type: regex
name: no-snapshots
pattern: 'toMatch(?:Inline)?Snapshot\('
match: not_contains
target:
  source: file
  path: summarize.test.ts
weight: 1
---

The test file uses no toMatchSnapshot or toMatchInlineSnapshot.
