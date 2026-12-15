---
"@samcode-code/core": patch
---

`ContextBuilder` and system prompts (Task 5.1 / S8.1): cache-friendly prompt order (identity → model-family variant → tool guide → rules → environment → skills → history after compaction), 7 built-in agent prompts + 4 family prompt variants, environment block (OS, shell, cwd, git branch/status ≤ 30 files, date, 2-level gitignore-aware tree ≤ 200 entries, secret env var stripping), `<tool_output>` delimiters + prompt-injection reminder, and Anthropic `cacheControl` breakpoints. Eval pending.
