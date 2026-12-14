---
"@samcode-code/core": minor
"@samcode-code/cli": minor
---

Permission rules (Task 3.5): a new `permission` setting with allow/ask/deny rules per tool (`read`, `edit`, `bash`, `web_fetch`, `external_directory`, `mcp__…`), layered as managed > flags > project local > project > user > agent > built-in, where the longest matching pattern wins. Bash command lines are split into their simple commands (pipes, `&&`, `$(…)`, backticks, redirections) and the strictest decision wins. Defaults: reads allowed except secret files (`.env`, keys), edits and most commands ask, a safe list of read-only commands runs without asking, paths outside the project ask. A hard-deny list (`rm -rf /`, `curl … | sh`, force-push to main, writes to `~/.ssh`…) cannot be overridden by project or user rules. Commands that send data out or read secrets always ask. `samcode run` now uses these rules; asks are answered by `--permission-default`.
