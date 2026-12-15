# Hooks Cookbook

Hooks let you run shell scripts automatically on agent lifecycle events (`session_start`, `user_prompt`, `pre_tool`, `post_tool`, `stop`, `notification`, `pre_compact`).

## Configuration

Add hooks under `hooks` in `~/.config/samcode/config.jsonc` or `.samcode/config.jsonc`:

```jsonc
{
  "hooks": {
    "post_tool": [
      {
        "match": "^(edit|multi_edit|write)$",
        "command": "npx prettier --write $SAMCODE_FILE_PATHS"
      }
    ],
    "pre_tool": [
      {
        "match": "^(edit|write)$",
        "command": "./scripts/guard-migrations.sh"
      }
    ]
  }
}
```

## Protocol & Exit Codes
- **Stdin**: JSON payload `{ event, sessionId, cwd, tool?, input?, output?, prompt?, filePaths? }`.
- **Environment**: `SAMCODE_EVENT`, `SAMCODE_TOOL`, `SAMCODE_FILE_PATHS`, `SAMCODE_SESSION_ID`.
- **Exit 0**: Continue. Optionally print `{"context": "..."}` to stdout to inject context on `user_prompt` or `session_start`.
- **Exit 2**: **Block** the action; stderr is returned to the model (`pre_tool`) or user (`user_prompt`).
- **Any other non-zero exit** (or > 60 s timeout): Logs a warning and continues.

## Security
- Project-defined hooks **never run in untrusted folders**.
