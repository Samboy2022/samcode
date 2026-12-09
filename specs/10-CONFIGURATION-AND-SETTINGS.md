# 10 — Configuration & Settings

Code: `packages/core/src/config/`. JSON Schema generated from Zod (`scripts/gen-schema.ts`) and published at `https://samcode.dev/schema/config.json` for editor autocomplete.

---

## 1. Files and precedence (highest first)

| # | Layer | Location | Committed? |
|---|---|---|---|
| 1 | **Managed** (org/admin, P2) | macOS `/Library/Application Support/SamCode/managed.jsonc`, Linux `/etc/samcode/managed.jsonc`, Windows `%ProgramData%\SamCode\managed.jsonc` | n/a — cannot be overridden |
| 2 | CLI flags | `--model`, `--agent`, `--yolo`, `--config <file>` … | — |
| 3 | Env vars | `SAMCODE_MODEL`, `SAMCODE_THEME`, `SAMCODE_CONFIG`, `SAMCODE_PERMISSION_MODE` … | — |
| 4 | Project local | `<root>/.samcode/config.local.jsonc` | no (auto-added to `.gitignore`) |
| 5 | Project | `<root>/.samcode/config.jsonc` (also `samcode.jsonc` at root) | yes |
| 6 | User | `~/.config/samcode/config.jsonc` | — |
| 7 | Defaults | built-in | — |

Merge: deep merge for objects; arrays **replace** except `instructions`, `plugins`, `mcp` (merged by key). Untrusted folders: layer 5 is applied only for non-security keys (16 §3).
Format: JSONC (comments + trailing commas). Invalid config → TUI shows an error banner with path + line + message, and starts with the last valid config.

## 2. Full schema (user-facing keys)

```jsonc
{
  "$schema": "https://samcode.dev/schema/config.json",

  // — Models —
  "model": "anthropic/claude-sonnet-5-5",          // default model
  "smallModel": "google/<a current flash/mini model>", // titles, summaries, compaction (any cheap model); wizard picks one from the catalogue
  "fallbackModels": [],
  "reasoning": { "effort": "medium" },
  "provider": { /* custom providers & overrides, 09 §2.1 */ },
  "disabledProviders": [],
  "enabledProviders": null,                        // allow-list (null = all)

  // — Agents & behaviour —
  "agent": "build",                                // default primary agent
  "agents": { "build": { "model": "...", "permission": { } } },   // overrides for built-ins
  "maxSteps": 100,
  "instructions": ["docs/CONVENTIONS.md"],         // extra rules files
  "compaction": { "auto": true, "threshold": 0.85, "keepRecentTurns": 2, "pruneToolOutputs": true },
  "edit": { "format": "auto" },                    // auto | replace | patch

  // — Permissions —
  "permission": { "mode": "default", "edit": "ask", "bash": { "*": "ask" }, "read": { }, "web_fetch": "ask",
                  "external_directory": "ask", "trustedInstallHosts": [] },
  "sandbox": { "enabled": false, "network": "ask", "writablePaths": [] },
  "protectedBranches": ["main", "master", "production"],

  // — UI —
  "theme": "system",
  "ui": {
    "diffStyle": "auto",               // auto | unified | split
    "showReasoning": "collapsed",      // hidden | collapsed | expanded
    "codeLineNumbers": false,
    "asciiOnly": false,
    "reducedMotion": false,
    "plain": false,
    "showCost": true,
    "showTokens": true,
    "compactToolCards": true,
    "scrollback": 2000,
    "notifications": "bell"            // off | bell | os
  },
  "keybinds": { "model.picker": "ctrl+m", "agent.next": "tab" },
  "language": "en",

  // — Shell & tools —
  "shell": { "unix": "auto", "windows": "pwsh" },  // windows: pwsh | powershell | git-bash | cmd
  "tools": { "web_search": false, "lsp": false },
  "lsp": { "typescript": { "command": ["typescript-language-server", "--stdio"] } },
  "ignore": ["**/node_modules/**", "**/vendor/**", "**/.git/**"],

  // — Extensibility —
  "mcp": { "github": { "type": "remote", "url": "https://api.githubcopilot.com/mcp/", "enabled": true } },
  "hooks": { "post_tool": [{ "match": "edit|write", "command": "npx prettier --write $SAMCODE_FILE_PATHS" }] },
  "plugins": ["samcode-plugin-laravel"],
  "skills": { "paths": ["~/.config/samcode/skills", ".samcode/skills"] },

  // — Cost —
  "budget": { "session": null, "daily": null },
  "currency": { "code": "USD" },

  // — Updates & telemetry —
  "autoupdate": "notify",              // off | notify | auto
  "channel": "stable",                 // stable | beta | nightly
  "telemetry": false,

  // — Sessions —
  "sessions": { "retentionDays": 90, "checkpoints": { "enabled": true, "maxTurns": 50, "maxFileSizeMb": 5 } },

  // — Cloud (future; ignored in OSS build without a token) —
  "cloud": { "url": "https://api.samcode.dev", "sync": false }
}
```

## 3. Environment variables

| Var | Meaning |
|---|---|
| `SAMCODE_CONFIG` | path to an extra config file (layer 3) |
| `SAMCODE_CONFIG_DIR` / `SAMCODE_DATA_DIR` | override config/data dirs |
| `SAMCODE_MODEL`, `SAMCODE_AGENT`, `SAMCODE_THEME` | quick overrides |
| `SAMCODE_PERMISSION_MODE` | default / acceptEdits / plan / auto |
| `SAMCODE_DISABLE_AUTOUPDATE=1`, `SAMCODE_TELEMETRY=0` | |
| Provider keys | `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `DEEPSEEK_API_KEY`, `MISTRAL_API_KEY`, `XAI_API_KEY`, `AZURE_API_KEY`, … |
| `NO_COLOR`, `FORCE_COLOR` | colour control |
| `HTTPS_PROXY`, `NO_PROXY`, `NODE_EXTRA_CA_CERTS` | corporate networks |

## 4. Permission rule syntax
See 08 §3.1. Valid values: `"allow" | "ask" | "deny"` or `{ "<pattern>": value }`. Tools: `read`, `edit` (covers write/edit/multi_edit/apply_patch), `bash`, `web_fetch`, `web_search`, `task`, `external_directory`, `mcp__<server>__<tool>` (globs allowed).

## 5. Settings screen (`/settings`)
Groups: **General** (default agent, model, small model, language, autoupdate) · **Appearance** (theme with live preview, diff style, reasoning display, ASCII, motion, cost/tokens display) · **Permissions** (mode, edit default, bash rules editor, trusted folders list) · **Providers** (status, login/logout, custom providers) · **Context** (compaction settings, instructions files) · **Keybindings** · **MCP** (servers, enable/disable, auth) · **Privacy** (telemetry toggle with exact event list) · **Advanced** (max steps, shell, sandbox, LSP).
Each change shows which file it will be written to (User / Project / Project local) with a selector; validation errors inline.

## 6. Managed settings (P2, for teams)
Same schema; keys set here are locked and shown with a 🔒 in `/settings`. Typical: `permission` hard rules, `enabledProviders`, `telemetry`, `mcp` allow-list, `autoupdate`.
