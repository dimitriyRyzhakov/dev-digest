---
type: regex
name: no-real-clock-or-random
pattern: '^(?![ \t]*//)[^\n]*(?:Date\.now\(|new Date\([ \t]*\)|Math\.random\()'
flags: 'm'
match: not_contains
target:
  source: file
  path: session.test.ts
weight: 1
---

The test file never reads the real clock or randomness: no Date.now(), no argument-less new Date(), no Math.random().
