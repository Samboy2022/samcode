# Headless runs (`samcode run`)

> Stub (Build Plan Tasks 2.10 and 3.12). Full page in the docs epic; spec: [S14] §1.

```bash
samcode run "Fix the failing tests" -m anthropic/claude-sonnet-5-5 \
  --allow edit --allow "bash(npm test*)" --max-steps 40 --max-cost 0.50
git diff | samcode run "Review this diff" -m openai/gpt-5 --json
```

- **Output:** the final answer (default); `--json` prints one object at the end:
  `{ sessionId, result, usage, cost, filesChanged, exitReason }`; `--stream-json` prints every event
  as one JSON line while the run goes. `--quiet` prints only the final answer.
- **Permissions:** there are no dialogs. Rules come from your config, the project's config (only
  stricter when the folder is not trusted) and these flags, for this run only:
  - `--allow "tool(pattern)"` / `--deny "tool(pattern)"`, repeatable, for example `--allow edit`,
    `--allow "bash(npm test*)"`, `--deny "bash(git push*)"`. Tools: `read`, `edit`, `bash`,
    `web_fetch`, `web_search`, `task`, `external_directory`, `mcp__<server>__<tool>`.
  - Anything still asking is answered by `--permission-default` (`deny` unless you pass `allow`).
  - The hard-deny list (for example `rm -rf /`, force-push to `main`) is never allowed.
- **Mode:** `SAMCODE_PERMISSION_MODE=acceptEdits|plan|auto` or `permission.mode` in config. `auto`
  is refused in a folder you have not trusted.
- **Limits:** `--max-steps n`, `--max-cost <usd>`, and `budget.session` / `budget.daily` in config
  stop the run (exit code 3).
- **Piped input** is added to the prompt as a fenced block.
- **Continue:** `--continue` (last session in this folder) or `--session <id>`.
- **Exit codes:** `0` done · `1` error · `2` an action was denied, or the agent needed your input
  (`ask_user`, or it got stuck repeating itself) · `3` step, cost or budget limit · `130`
  interrupted (Ctrl+C).
  `exitReason` in `--json`: `done`, `error`, `permission_denied`, `needs_input`, `max_steps`,
  `max_cost`, `budget`, `interrupted`.

Usage and cost of every step are recorded in `~/.local/state/samcode/usage-YYYY-MM.jsonl`.
