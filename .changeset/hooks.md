---
"@samcode-code/core": patch
"@samcode-code/cli": patch
---

Lifecycle hooks (Task 6.5 / S11.3): `HookRunner` supporting `session_start`, `user_prompt`, `pre_tool`, `post_tool`, `stop`, `notification`, and `pre_compact` with JSON stdin, `SAMCODE_EVENT`/`SAMCODE_TOOL`/`SAMCODE_FILE_PATHS`/`SAMCODE_SESSION_ID` env vars, `match` regex, 60 s default timeout, exit 0 (`{ context }`), exit 2 blocking (stderr returned to model/user), non-zero warning, untrusted-folder project hook blocking, loop integration in `AgentRunner` & `dispatchTools`, and `docs/user/hooks-cookbook.md`.
