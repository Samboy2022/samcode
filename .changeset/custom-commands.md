---
"@samcode-code/core": patch
"@samcode-code/cli": patch
---

Custom slash commands (Task 6.3 / S10.3): discovers `~/.config/samcode/commands/**/*.md` and `.samcode/commands/**/*.md` with subfolder `ns:name` namespaces and front-matter (`description`, `agent`, `model`, `argument-hint`), expands `$ARGUMENTS`, `$1..$9`, permission-gated `` !`cmd` `` (always requiring confirmation in untrusted folders), and `@file` mentions; wired `CoreAPI.listCommands` and `docs/user/write-a-command.md`.
