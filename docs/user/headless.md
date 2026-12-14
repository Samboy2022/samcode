# Headless runs (`samcode run`)

> Stub (Build Plan Task 2.10). Full page in the docs epic; spec: [S14] §1.

```bash
samcode run "Fix the failing tests" -m anthropic/claude-sonnet-5-5 --permission-default allow --max-steps 40 --max-cost 0.50
git diff | samcode run "Review this diff" -m openai/gpt-5 --json
```

- **Output:** the final answer (default); `--json` prints one object at the end:
  `{ sessionId, result, usage, cost, filesChanged, exitReason }`; `--stream-json` prints every event
  as one JSON line while the run goes.
- **Permissions:** there are no dialogs. Every action that would ask is answered by
  `--permission-default` (`deny` unless you pass `allow`). `--allow "bash(npm test*)"` rules arrive with
  the permission engine.
- **Limits:** `--max-steps n` and `--max-cost <usd>` stop the run (exit code 3).
- **Piped input** is added to the prompt as a fenced block.
- **Continue:** `--continue` (last session in this folder) or `--session <id>`.
- **Exit codes:** `0` done · `1` error · `3` step or cost limit · `130` interrupted (Ctrl+C).
  `2` (a denied action blocked the task) arrives with the permission engine.

Usage and cost of every step are recorded in `~/.local/state/samcode/usage-YYYY-MM.jsonl`.
