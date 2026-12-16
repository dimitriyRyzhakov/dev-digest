---
type: regex
name: comment-before-every-expect
pattern: '^(?![ \t]*//)(?![^\n]*\*/[ \t]*$)[^\n]*\S[^\n]*\n(?=(?:[ \t]*\n)*[ \t]*(?:await[ \t]+)?expect(?:\.soft)?\()'
flags: 'm'
match: not_contains
target:
  source: file
  path: fetch-json.test.ts
weight: 1
---

Every expect(...) assertion in the test file is directly preceded by a comment stating the expected behaviour (or a 'TODO: contract unclear').
