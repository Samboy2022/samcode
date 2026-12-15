---
"@samcode-code/core": patch
"@samcode-code/tui": patch
"@samcode-code/cli": patch
---

`Compactor` and output pruning (Task 5.5 / S8.4): auto-compaction at configured threshold (default 0.85) and manual `/compact [focus]` via `CoreAPI.compact`; prunes old `read`/`grep`/`bash` tool outputs (> 3 turns old) first and skips LLM summarisation if ≥ 20 % freed; summarises older turns with `smallModel` (goal, decisions, files changed, state, todos, errors, preferences) while keeping `keepRecentTurns` intact and preserving originals in the session log for `/rewind`; emits `compaction.started`/`completed` with tokens before/after; hooks context-length-exceeded recovery in `AgentRunner`. Eval pending.
