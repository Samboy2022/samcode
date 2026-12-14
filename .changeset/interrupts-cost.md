---
"@samcode-code/core": patch
---

Interrupts: `CoreAPI.prompt()` runs a turn with its own `AbortController`, and `interrupt()` stops the model stream and kills running commands (whole process group) within 200 ms. Partial text is kept and marked `interrupted`. Cost tracking: `CostTracker` prices each step from the catalogue, cache reads and writes included, and appends it to `usage-YYYY-MM.jsonl`. Totals are available per turn, session, day and model. `formatCost` shows NGN or another currency when you set a manual rate (Task 2.9).
