---
"@samcode-code/core": minor
"@samcode-code/tui": minor
"@samcode-code/cli": minor
---

More slash commands work: `/think off|low|medium|high` sets the reasoning effort for the rest of the session, `/cost` shows what this session, today and this month cost (with a per-model breakdown), `/status` shows version, folder, model, providers you are logged in to, context use and config files, `/permissions` shows the mode and your permission rules, and `/keys` lists the keyboard shortcuts. `/help` (or `?` on an empty input) opens a scrollable list of commands and keys.

Core: `UserInput.reasoning` sets the reasoning effort from that message on.
