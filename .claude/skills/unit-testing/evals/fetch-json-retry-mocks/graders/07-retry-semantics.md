---
type: llm
focus: trace
weight: 1
---

The tests show that a 4xx response is not retried (fetchImpl called once) and that a 5xx is retried up to retries and then rethrown.
