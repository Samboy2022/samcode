# 11 — TUI Screens, Dialogs, Slash Commands & CLI

Code: `packages/tui/src/`, `packages/cli/src/commands/`. Visual rules in 03.

---

## 1. Rendering model
- Ink renders a **static region** (completed messages, written once using `<Static>` so scrollback stays native and cheap) + a **live region** (streaming message, running tool cards, todo panel, input, status bar).
- Default mode is **inline** (keeps terminal scrollback, like Claude Code). Optional `ui.fullscreen: true` uses the alternate screen with an internal scroll view.
- Streaming text throttled to ≤ 30 fps; Markdown re-parsed incrementally (only the last block).
- Resize: re-layout live region; static region is not re-rendered.

## 2. Main screen layout

```
✦ samcode · billsverse · ⎇ feature/paystack ●                               [ BUILD ]
──────────────────────────────────────────────────────────────────────────────────
› Add Paystack checkout to the wallet top-up page

  I'll read the current top-up flow first.
  ✓ read app/Modules/Wallet/Http/Controllers/TopUpController.php (142 lines)
  ✓ grep "Paystack" in app/ (0 matches)
  ✓ edit app/Modules/Wallet/Services/PaystackService.php  (+58 −0)
  ⠼ bash  php artisan test --filter=TopUp            running · 3.1s
     │ PASS  Tests\Feature\TopUpTest > it initialises a transaction
  ┌ Todo ───────────────────────────┐
  │ ☑ Inspect current top-up flow   │
  │ ◐ Add PaystackService            │
  │ ☐ Wire controller + routes       │
  └─────────────────────────────────┘
╭──────────────────────────────────────────────────────────────────────────────╮
│ › Ask anything · @ files · / commands · ! shell · # memory                    │
╰──────────────────────────────────────────────────────────────────────────────╯
 build · anthropic/claude-sonnet-5-5   ▰▰▰▱▱▱▱▱ 31%   ↑18.2k ↓2.1k   $0.084   ⏎ send · esc stop
```

Responsive rules: < 100 cols → status bar drops tokens; < 80 cols → model name shortened; ≥ 120 cols → todo panel docks right; ≥ 140 cols → split diffs.

## 3. Dialogs

| Dialog | Trigger | Content |
|---|---|---|
| Permission | `permission.asked` | 03 §6; diff preview for edits, full command for bash, domain for fetch; keys 1–5 |
| Model picker | `/model`, Ctrl+M | search; groups: Favourites, Recent, by provider; columns: context, $ in/out per 1M, tags (vision, reasoning, free); Tab toggles favourite |
| Agent picker | `/agent` | list with descriptions and colours |
| Session picker | `/resume`, `samcode -r` | title, relative date, model, cost, message count; preview pane; delete/rename keys |
| Rewind | `/rewind`, Esc Esc on empty input | list of user messages; choose → options: restore files + conversation / conversation only / files only |
| Theme picker | `/theme` | live preview while moving selection; Enter saves |
| Settings | `/settings` | 10 §5 |
| MCP | `/mcp` | servers with status, tools count, auth button, enable toggle, logs |
| Cost | `/cost` | breakdown tables |
| Help | `/help`, `?` | commands + keybindings |
| Ask user | `question.asked` | options list or text input |
| Login | `/login` | provider list → key input or OAuth |
| First-run wizard | first launch | theme → provider → key → model → telemetry choice → trust folder |
| Update notice | update available | one-line toast with `samcode upgrade` |

## 4. Slash commands (built-in)

| Command | Action |
|---|---|
| `/help` | Help dialog |
| `/new` (`/clear`) | Start a new session in this project |
| `/resume` | Session picker |
| `/rename <title>` | Rename session |
| `/export [md\|json] [path]` | Export session |
| `/model [ref]` | Picker or direct switch |
| `/agent [name]` | Picker or switch |
| `/think <off\|low\|medium\|high>` | Reasoning effort |
| `/compact [focus]` | Compact now |
| `/undo` | Revert last turn's file changes |
| `/rewind` | Rewind dialog |
| `/init` | Generate `AGENTS.md` |
| `/memory` | Open rules file in `$EDITOR` |
| `/cost` | Cost dialog |
| `/status` | Version, model, provider auth, context, rules loaded, MCP, permissions mode |
| `/permissions` | View/edit rules and session grants |
| `/mcp` | MCP dialog |
| `/theme` | Theme picker |
| `/settings` | Settings |
| `/keys` | Keybinding map |
| `/login [provider]`, `/logout [provider]` | Auth |
| `/commit` (P1) | Draft commit message from diff, ask before committing |
| `/review` | Switch to review agent on current diff |
| `/doctor` | Run diagnostics inline |
| `/bug` | Open a pre-filled GitHub issue (redacted diagnostics, no conversation unless user opts in) |
| `/quit` (`/exit`) | Quit |
Custom commands (12 §3) appear in the palette under "Project" / "User" with their descriptions.

Input prefixes: `@` file mention picker · `/` command palette · `!` run a shell command directly (output added to context as a note, no model call) · `#` save a memory line to rules.

## 5. CLI reference

```
samcode [prompt]                       Start TUI (optionally with a first prompt)
  -c, --continue                    Continue last session in this project
  -r, --resume [id]                 Resume a session (picker if no id)
  -m, --model <provider/model>      Model for this run
  -a, --agent <name>                Agent for this run
      --yolo                        permission mode auto (refused in untrusted folders)
      --plan                        start in plan agent
      --config <file>               extra config layer
      --attach <url>                connect TUI to a running samcode server
      --plain                       screen-reader friendly output
      --debug                       verbose logs
  -v, --version · -h, --help

samcode run <prompt> [--json | --stream-json] [-m] [-a] [--max-steps n] [--max-cost usd]
         [--permission-default allow|deny] [--allow "bash(npm test*)"] [--continue|--session id] [--quiet]
samcode serve [--port 4096] [--host 127.0.0.1] [--allow-remote] [--token <t>]
samcode auth login|logout|list [provider]
samcode models [provider] [--refresh] [--json]
samcode mcp add <name> -- <command…> | add <name> --url <url> | list | remove <name> | auth <name>
samcode config get|set|edit|path [--scope user|project|local]
samcode sessions list|export|delete
samcode doctor
samcode upgrade [--channel stable|beta|nightly]
samcode uninstall [--keep-data]
```

## 6. Settings screen layout
Left: group list. Right: fields (toggle, select, text, list editor). Bottom hint: target file selector `[User ▾]` and `ctrl+s save · esc close`. Changing theme applies instantly; permission changes show a confirmation for relaxations.

## 7. Plain mode (`--plain`)
No boxes, no spinners, no colours unless requested; each event printed as a line: `Assistant: …`, `Tool edit src/x.ts: completed (+12 -3)`, `Permission needed: bash "npm install" [1] allow once [2] session [3] project [4] deny:`. Works with screen readers and dumb terminals.
