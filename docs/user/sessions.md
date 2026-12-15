# Sessions, Resume & Export

SamCode automatically persists every conversation as an append-only JSONL log under your project's data directory (`~/.local/share/samcode/projects/<hash>/sessions/` on Linux/macOS, `%LOCALAPPDATA%\samcode\projects\<hash>\sessions\` on Windows).

## Continuing & Resuming Sessions

- **Continue the latest session in this project:**
  ```bash
  samcode -c
  ```
- **Open the interactive session picker:**
  ```bash
  samcode -r
  ```
  Or run `/resume` inside the TUI. Child sub-agent sessions are hidden from the picker.
- **Resume a specific session by ID:**
  ```bash
  samcode -r ses_01J...
  ```

When resuming a session:
- SamCode re-validates the session's model against the model catalogue and prompts you to pick another if it is no longer available.
- Stale-read file snapshots reset so the agent re-reads files before editing them.

## Titles & Renaming

After the first assistant reply, SamCode uses your configured `smallModel` (or the current model) to generate a short title (≤ 6 words), falling back to the first 50 characters of your prompt.

Rename the current session at any time inside the TUI:
```text
/rename Paystack checkout refactor
```

## Exporting Sessions

Export any session as Markdown (with collapsible `<details>` tool calls and ```` ```diff ```` blocks) or versioned JSON (v1). **All API keys and tokens are automatically redacted.**

Inside the TUI:
```text
/export md
/export json ./session.json
```

From the CLI:
```bash
samcode sessions list
samcode sessions export <id> --format md --out session.md
samcode export <id> --format json
samcode sessions delete <id>
```
