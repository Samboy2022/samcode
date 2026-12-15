---
"@samcode-code/core": patch
"@samcode-code/tui": patch
"@samcode-code/cli": patch
---

Fixes from the Phase 5 review:
- Compaction: a second compaction no longer brings back what the first one summarised; the summary comes before the kept turns; one long turn can shed old tool output; no "Compacted" note when nothing was freed; a too-long request is not retried unchanged; summaries and auto-titles count in /cost and budgets; token calibration compares like with like.
- @mentions that need permission show the prompt (and Esc cancels it) instead of hanging; their contents no longer fill your message bubble or the rewind prefill.
- /init shows its permission prompts, never replaces an existing AGENTS.md (the draft goes to AGENTS.draft.md), and writes nothing if it stopped early.
- /resume shows the resumed session's activity; `samcode -c "prompt"` sends the prompt to the resumed session; rewinding no longer duplicates the message you edit; /undo, /rewind and /compact wait for the running turn.
- Security: `@import` cannot follow a symlink out of the project; text containing `</tool_output>` or `</mention>` cannot close the wrapper; session ids with path separators are rejected.
- The environment block names the configured shell, hides ignored paths, and is built once per turn.
