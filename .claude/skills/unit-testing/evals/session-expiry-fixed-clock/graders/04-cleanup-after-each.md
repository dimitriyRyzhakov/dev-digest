---
type: llm
focus: trace
weight: 1
---

Every fake timer, mock or spy the test file installs is restored in afterEach/afterAll (vi.useRealTimers, vi.restoreAllMocks or equivalent).
