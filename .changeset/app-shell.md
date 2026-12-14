---
"@samcode-code/tui": minor
"@samcode-code/cli": minor
"@samcode-code/core": patch
---

New interactive TUI (Task 4.2): `samcode [prompt]` opens the new interface built on the SamCode core. Finished messages go into your terminal's normal scrollback; only the live part redraws (at most 30 times a second). Tool calls show as cards with diffs and live command output, and permission asks offer five answers (keys 1–5). Pasting never sends by accident. `/model` opens a model picker with prices and remembers your choice; `/new`, `/help` and `/quit` work too. `--model`, `--yolo`, `--config` and `--plain` work on the root command. The project folder is the git root when you are inside a repository. The old prototype UI is gone.
