---
type: llm
focus: trace
weight: 1
---

The tests assert that isExpired is true exactly at issuedAt + ttl and false just before it (1 ms to 1 s earlier).
