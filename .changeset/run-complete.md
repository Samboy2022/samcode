---
"@samcode-code/cli": minor
"@samcode-code/core": minor
---

`samcode run` is complete (Task 3.12):
- `--allow "tool(pattern)"` and `--deny "tool(pattern)"` (repeatable) add rules for this run only.
- Exit code `2` when an action was denied or the agent needed input: an `ask_user` question with nobody to answer, or it got stuck repeating itself. `exitReason` is then `permission_denied` or `needs_input`.
- Exit code `3` covers step, cost and budget limits.
