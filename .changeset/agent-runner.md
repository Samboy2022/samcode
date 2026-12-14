---
"@samcode-code/core": patch
---

`AgentRunner`: the agent loop on AI SDK `streamText`, one step per call, with Zod-validated tool calls through `PermissionEngine.check()` (stub until Task 3.5), parallel read-only tools (max 8), output truncation, `maxSteps`, retries (4×, 1/2/4/8 s, `retry-after`), fallback models, a context-length hook, auth errors with a `/login` hint, and reasoning controls per provider (Task 2.8). The temporary `read`, `edit` and `bash` tools come from the prototype. The system prompt is the prototype's; eval pending.
