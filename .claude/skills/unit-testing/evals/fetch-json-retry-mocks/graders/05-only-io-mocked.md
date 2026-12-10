---
type: llm
focus: trace
weight: 1
---

fetch is replaced only through the fetchImpl option or a stubbed global that is restored afterwards; fetchJson itself is never mocked or spied on.
