---
type: llm
focus: trace
weight: 1
---

Retry warnings go to an injected fake logger or a restored console spy, so no real console.warn output is printed during the run.
