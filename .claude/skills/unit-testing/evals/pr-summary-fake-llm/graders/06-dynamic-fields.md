---
type: llm
focus: trace
weight: 1
---

id and createdAt are asserted as dynamic values (expect.any(String), a format regex, or against a pinned fake clock), never as an exact random UUID.
