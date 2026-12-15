---
"@samcode-code/core": patch
"@samcode-code/tui": patch
"@samcode-code/cli": patch
---

Built-in agents and Tab switching (Task 6.1 / S10.1): `AgentRegistry` (`build`, `plan`, `ask`, `debug`, `review`, sub-agents `general`, `explore`), per-agent tool filtering and stricter permission enforcement (`plan` read-only, `review` bash limited to `git diff/log/show/status`), chat-only models restricted to `ask`, `CoreAPI.listAgents`/`setAgent`, Tab/Shift+Tab cycling, `/review`, and `--agent`/`--plan` CLI flags. Eval pending.
