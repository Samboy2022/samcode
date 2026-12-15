---
"@samcode-code/core": patch
"@samcode-code/tui": patch
"@samcode-code/cli": patch
---

Session resume, continue, rename, export, and auto-titles (Task 5.7 / S9.1): `samcode -c`, `samcode -r [id]`, `/resume` picker (hides child sessions, re-validates model and resets stale-read snapshots on resume), auto-title generation via `smallModel` (≤ 6 words, 50-char fallback), `/rename`, `/export [md|json] [path]`, `samcode export <id>`, `samcode sessions list|export|delete`, redacted Markdown (`<details>` tool calls + diff fences) and versioned JSON export, plus `docs/user/sessions.md`.
