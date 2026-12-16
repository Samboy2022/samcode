# 02 — Product Requirements Document (PRD)

**Product:** SamCode · **Version:** 1.0 draft · **Date:** December 2026
**Priority:** **P0** must ship in 1.0 · **P1** should ship · **P2** later

---

## 1. Background and research findings

| # | Finding | Consequence |
|---|---|---|
| 1 | Kilo's CLI, VS Code and JetBrains clients are MIT-licensed; its Gateway and Cloud backend are published as source-available code, with security and abuse-protection code left out. | Same split for SamCode: MIT client/core now; a future cloud repo may use a different licence (17, 18). |
| 2 | Kilo CLI is a fork of OpenCode. Kilo lets users pick from 500+ models, switch models mid-task, and pay the provider's rate with no markup. | Multi-model + mid-session model switching is table stakes (FR-5.6). Study OpenCode's architecture (client/server split). |
| 3 | Kilo CLI ships built-in agents that you switch between with the Tab key. | Built-in agents + Tab switching (FR-2.4). |
| 4 | Vercel AI SDK provides one API for text, structured output and tool calling across providers (OpenAI, Anthropic, Google, Bedrock and more); version 7 is current. | Use it as the model layer (09) instead of writing 15 provider clients. |
| 5 | MCP 2026-07-28 moved to a stateless request/response core and deprecated the legacy HTTP+SSE transport. | MCP client supports stdio + Streamable HTTP; tolerant of both 2025-11-25 and 2026-07-28 servers (12). |
| 6 | `bun build --compile` produces single-file executables (code + deps + Bun runtime) and cross-compiles with `--target`. | Ship standalone binaries for users without Node (06). |
| 7 | Kilo distributes via npm, a curl install script, Homebrew, AUR and per-OS release binaries (including musl builds for Alpine). | Same channel set (FR-13). |

## 2. Users and roles

| Role | Description | Capabilities |
|---|---|---|
| **Interactive user** | Developer at a terminal | Everything in the TUI; approves risky actions |
| **Headless caller** | Script/CI running `samcode run` or the SDK | Same engine; permissions must be pre-configured (no prompts) |
| **Project maintainer** | Commits project config | Project-level config, rules, agents, commands, MCP servers (in repo) |
| **Org admin** (P2, cloud) | Manages a team | Managed settings that users can't override (10 §6) |
| **Plugin/MCP author** | Extends SamCode | Plugin API, MCP servers |

## 3. Functional requirements

### FR-1 CLI and startup
| ID | Requirement | Pri |
|---|---|---|
| FR-1.1 | `samcode` in a directory opens the TUI with that directory as the project root (git root if inside a repo). | P0 |
| FR-1.2 | `samcode "prompt"` opens TUI and immediately submits the prompt. `samcode -c/--continue` resumes the last session for this project; `samcode -r/--resume [id]` opens the session picker. | P0 |
| FR-1.3 | `samcode run "prompt" [--json\|--stream-json] [--model] [--agent] [--max-turns n] [--max-cost $]` runs headless and exits with code 0 (done), 1 (error), 2 (permission denied/needs input), 3 (budget hit). | P0 |
| FR-1.4 | `samcode auth login\|logout\|list`, `samcode models [provider]`, `samcode mcp add\|list\|remove`, `samcode config get\|set\|edit`, `samcode doctor`, `samcode upgrade`, `samcode serve`, `samcode export <id>`. | P0 |
| FR-1.5 | First run shows a setup wizard: choose theme → choose provider → paste/obtain API key (or pick Ollama/OpenRouter free) → choose default model → done. | P0 |
| FR-1.6 | Startup to input-ready ≤ 400 ms (binary) / 800 ms (Node), measured without MCP servers. | P0 |
| FR-1.7 | Piped input supported: `cat error.log \| samcode run "explain"`. | P1 |

### FR-2 Agent loop and agents
| ID | Requirement | Pri |
|---|---|---|
| FR-2.1 | The agent loop streams model output, executes requested tools (parallel when the model requests several independent read-only tools), feeds results back, and repeats until the model stops, the user interrupts, or a limit hits. | P0 |
| FR-2.2 | Limits: max steps per turn (default 100), max cost per session (optional), per-tool timeout, repetition detector (same failing tool call 3× → stop and ask). | P0 |
| FR-2.3 | Built-in agents: `build` (default, all tools), `plan` (read-only tools; edits/bash denied; ends with a plan), `ask` (no tools that change anything; explains), `debug` (build + debugging prompt), `review` (read-only, git diff focused). | P0 |
| FR-2.4 | Tab cycles primary agents; `@agent-name` in a message invokes a sub-agent; `/agent` opens the picker. | P0 |
| FR-2.5 | Custom agents defined in Markdown with YAML front-matter (`~/.config/samcode/agents/*.md`, `.samcode/agents/*.md`) — prompt, model, tools, permissions, temperature. | P0 |
| FR-2.6 | `task` tool lets an agent start a sub-agent with fresh context and get back its final answer; sub-agent tokens/cost roll up to the session. | P1 |
| FR-2.7 | `todo` tool: agent maintains a visible checklist for multi-step work. | P0 |
| FR-2.8 | Esc interrupts the current step immediately (aborts the stream and kills running tools); a second Esc clears the input. | P0 |
| FR-2.9 | Message queueing: the user may type while the agent works; queued messages are injected at the next step boundary. | P1 |

### FR-3 Tools
| ID | Requirement | Pri |
|---|---|---|
| FR-3.1 | `read` (with line ranges, images, PDFs as text where possible, notebooks), `list`, `glob`, `grep` (ripgrep). | P0 |
| FR-3.2 | `write` (create/overwrite), `edit` (exact string replace, must match once unless `replace_all`), `multi_edit` (several edits to one file atomically), `apply_patch` (unified diff, for models that prefer patches). | P0 |
| FR-3.3 | `bash`: runs in the project dir with the user's shell; streams output; timeout default 2 min (max 10); background mode returns a handle with `bash_output`/`bash_kill`. Windows: PowerShell or Git Bash per config. | P0 |
| FR-3.4 | `web_fetch` (URL → Markdown, size-capped) and `web_search` (provider-native search when available, else a configured search API). | P1 |
| FR-3.5 | `ask_user`: the agent asks a multiple-choice or free-text question rendered as a dialog. | P0 |
| FR-3.6 | `lsp_diagnostics` (P1): errors/warnings from language servers (TypeScript, PHP/Intelephense, Python) after edits. | P1 |
| FR-3.7 | Every tool has a Zod input schema, a description tuned for models, a permission category, and a renderer for the TUI. | P0 |
| FR-3.8 | Files are read before edit: `edit`/`write` on an existing file fails if the agent hasn't read it in this session or it changed on disk since the read ("stale read" protection). | P0 |

### FR-4 Permissions
| ID | Requirement | Pri |
|---|---|---|
| FR-4.1 | Every tool call resolves to `allow`, `ask` or `deny` using rules (10 §4) in precedence: managed > CLI flags > project local > project > user > agent defaults > built-in defaults. | P0 |
| FR-4.2 | Defaults: reads allow; edits ask (until "allow edits this session"); bash asks except a safe list (`ls`, `pwd`, `git status`, `git diff`, `cat`…); web_fetch asks per domain. | P0 |
| FR-4.3 | Ask dialog: Allow once · Allow always for this session (pattern) · Allow always for project (writes rule) · Deny · Deny with feedback (text sent to the model). | P0 |
| FR-4.4 | Paths outside the project root require permission even for reads; `.env*`, keys and credential files are read-protected by default. | P0 |
| FR-4.5 | `--yolo` / `permissions.mode: "auto"` skips asks except hard denies; the TUI shows a red YOLO badge. | P0 |
| FR-4.6 | Hard-deny list cannot be overridden except by managed settings: `rm -rf /`, `rm -rf ~`, fork bombs, `curl … \| sh` to unknown hosts, `git push --force` to protected branches (configurable). | P0 |
| FR-4.7 | Optional OS sandbox for bash (P1): macOS `sandbox-exec` profile, Linux `bubblewrap`, Docker fallback; network on/off. | P1 |

### FR-5 Providers and models
| ID | Requirement | Pri |
|---|---|---|
| FR-5.1 | Providers in 09 §2 supported at launch; any OpenAI-compatible endpoint by `baseURL` + key. | P0 |
| FR-5.2 | Auth: API keys stored in the OS keychain (fallback encrypted file); env vars honoured (`ANTHROPIC_API_KEY`…); OAuth device flow where a provider offers it (OpenRouter). | P0 |
| FR-5.3 | Model catalogue with context window, max output, input/output/cache prices, tool support, vision, reasoning support; refreshed and cached daily. | P0 |
| FR-5.4 | Model picker (`/model`, Ctrl+M) with search, favourites, recent, prices per 1M tokens. | P0 |
| FR-5.5 | Per-agent default model and a "small model" for cheap tasks (titles, summaries, compaction). | P0 |
| FR-5.6 | Switch model mid-session; history is converted to the new provider's format transparently. | P0 |
| FR-5.7 | Reasoning/thinking controls (effort low/medium/high, budget tokens) mapped per provider. | P1 |
| FR-5.8 | Retries with exponential backoff on 429/5xx; fallback model list on repeated failure (configurable). | P0 |
| FR-5.9 | Prompt caching enabled automatically where supported (Anthropic cache control, OpenAI/Gemini automatic caching). | P1 |

### FR-6 Context management
| ID | Requirement | Pri |
|---|---|---|
| FR-6.1 | Load rules from `AGENTS.md` (also `CLAUDE.md`, `.cursorrules`, `.github/copilot-instructions.md` if present) in project root + parent dirs + `~/.config/samcode/AGENTS.md`. | P0 |
| FR-6.2 | `@path` mentions attach files/folders (with fuzzy picker); pasted images attach for vision models. | P0 |
| FR-6.3 | Context meter: % of the model's window used, shown in the status bar. | P0 |
| FR-6.4 | Auto-compaction at 85 % (configurable): summarise older turns with the small model, keep recent turns + open todos + file list; `/compact [focus]` manually. | P0 |
| FR-6.5 | Large tool outputs truncated with a note and saved to a temp file the agent can read with ranges. | P0 |
| FR-6.6 | `/init` analyses the repo and writes a starter `AGENTS.md`. | P0 |
| FR-6.7 | Memory: `#` prefix ("# always use Pest") appends a line to the chosen rules file. | P1 |

### FR-7 TUI
| ID | Requirement | Pri |
|---|---|---|
| FR-7.1 | Layout in 11 §2: header, message stream, tool cards, todo panel, input box, status bar. | P0 |
| FR-7.2 | Streaming Markdown with syntax-highlighted code blocks; coloured diffs for edits (inline or side-by-side ≥ 140 cols). | P0 |
| FR-7.3 | Multi-line input (Shift+Enter / `\` + Enter), history (↑/↓), external editor (Ctrl+G opens `$EDITOR`). | P0 |
| FR-7.4 | Slash command palette with fuzzy search (11 §4). | P0 |
| FR-7.5 | Dialogs: permission, model picker, agent picker, session picker, theme picker, settings, MCP status, help/keys, ask_user. | P0 |
| FR-7.6 | Works in 80×24 minimum; adapts at 120+ cols (side panels). | P0 |
| FR-7.7 | Mouse: scroll and click on links (where the terminal supports it); copy mode. | P1 |
| FR-7.8 | Notifications: terminal bell / OS notification when a long turn finishes or needs permission (configurable). | P1 |

### FR-8 Themes and settings
| ID | Requirement | Pri |
|---|---|---|
| FR-8.1 | 12 built-in themes (03 §3) + `system` (follow terminal light/dark via OSC 11 query). | P0 |
| FR-8.2 | Custom themes as JSON in `~/.config/samcode/themes/` with hot reload. | P0 |
| FR-8.3 | Colour-depth detection: truecolor → 256 → 16 colours with mapped palettes; `NO_COLOR` respected. | P0 |
| FR-8.4 | Settings screen (`/settings`) editing every user-level setting in 10 with validation and instant apply. | P0 |
| FR-8.5 | Keybindings customisable in config; `/keys` shows the active map. | P1 |

### FR-9 Sessions, checkpoints and git
| ID | Requirement | Pri |
|---|---|---|
| FR-9.1 | Sessions auto-save after every step (append-only JSONL). | P0 |
| FR-9.2 | Session list per project with title (auto-generated), date, model, cost; rename, delete, export Markdown/JSON. | P0 |
| FR-9.3 | Checkpoint before each file-changing tool call; `/undo` reverts the last turn's changes; `/rewind` picks any earlier message and restores files + conversation. | P0 |
| FR-9.4 | Checkpoints stored in a shadow git store (not the user's repo history). | P0 |
| FR-9.5 | Git awareness: show branch and dirty state; never commit/push unless asked; `/commit` drafts a message from the diff. | P1 |

### FR-10 Extensibility
| ID | Requirement | Pri |
|---|---|---|
| FR-10.1 | MCP client: stdio and Streamable HTTP servers, OAuth for remote servers, tools/resources/prompts; per-server enable/disable; tool names namespaced `mcp__server__tool`. | P0 |
| FR-10.2 | Custom slash commands from Markdown files with `$ARGUMENTS`, `!`command`` interpolation and front-matter (agent, model, description). | P0 |
| FR-10.3 | Hooks: shell commands on `session_start`, `user_prompt`, `pre_tool`, `post_tool`, `stop`, `notification`; JSON on stdin; exit codes can block. | P1 |
| FR-10.4 | Skills: folders with `SKILL.md` (name, description) discovered and loaded on demand by the agent. | P1 |
| FR-10.5 | Plugin API (TypeScript modules) to add tools, providers, commands, themes, event listeners. | P1 |

### FR-11 Headless, server and integrations
| ID | Requirement | Pri |
|---|---|---|
| FR-11.1 | `samcode serve --port` starts the core server (HTTP + SSE); the TUI uses the same API in-process or remote. | P0 |
| FR-11.2 | `@samcode/sdk` TypeScript client for the server API. | P1 |
| FR-11.3 | GitHub Action `samcode-code/action` for PR review and issue fixing. | P1 |
| FR-11.4 | Editor protocol support (ACP — Agent Client Protocol, P2) so editors like Zed can host SamCode. | P2 |

### FR-12 Cost and usage
| ID | Requirement | Pri |
|---|---|---|
| FR-12.1 | Track input/output/cache tokens and cost per step, turn, session, day; show in status bar and `/cost`. | P0 |
| FR-12.2 | Budgets: per-session and per-day limits with warning at 80 % and stop at 100 %. | P1 |
| FR-12.3 | Currency display USD by default; optional NGN (or any) with a configured/manual rate. | P1 |

### FR-13 Updates and distribution
| ID | Requirement | Pri |
|---|---|---|
| FR-13.1 | Channels: npm (`@samcode-code/cli`), curl/PowerShell install scripts, GitHub Releases binaries (darwin-arm64/x64, linux-x64/arm64 glibc+musl, windows-x64/arm64), Homebrew tap, Scoop bucket, winget, Docker image. | P0 |
| FR-13.2 | Update check once a day (non-blocking), `samcode upgrade` using the install method detected; `autoupdate` setting. | P0 |
| FR-13.3 | Release channels: `stable`, `beta`, `nightly`. | P1 |

### FR-14 Telemetry and diagnostics
| ID | Requirement | Pri |
|---|---|---|
| FR-14.1 | Telemetry **off by default**; first-run asks; when on, only anonymous usage events (16 §5). Never code, prompts, paths or keys. | P0 |
| FR-14.2 | `samcode doctor` checks runtime, terminal capabilities, keys present, ripgrep, MCP servers, config validity, network to providers. | P0 |
| FR-14.3 | Debug log `~/.local/share/samcode/logs/` with `--debug`; redacts secrets. | P0 |

### FR-15 Cloud readiness (hooks only in v1)
| ID | Requirement | Pri |
|---|---|---|
| FR-15.1 | Provider registry accepts a `samcode` provider type (gateway) without code changes elsewhere. | P0 |
| FR-15.2 | Auth module supports a device-code login flow interface (implemented later by SamCode Cloud). | P1 |
| FR-15.3 | Session export format stable and versioned (for future sync/share). | P0 |

## 4. Status models (canonical — must match 05 §7)
- **Turn:** `idle → streaming → tool_pending_permission → tool_running → streaming … → done` · `→ interrupted` · `→ error` · `→ budget_exceeded`.
- **Tool call:** `requested → (allowed | asking → allowed | denied) → running → (completed | failed | cancelled)`.
- **MCP server:** `disabled | connecting | connected | needs_auth | failed`.
- **Session:** `active | idle | archived`.

## 5. Non-functional requirements
| ID | Area | Requirement |
|---|---|---|
| NFR-1 | Performance | Startup per FR-1.6; keystroke-to-render ≤ 16 ms; first token latency dominated by provider (overhead ≤ 50 ms). |
| NFR-2 | Memory | ≤ 250 MB RSS for a 200-message session. |
| NFR-3 | Reliability | Crash-free sessions ≥ 99.5 %; session file never corrupted (append-only + fsync per step). |
| NFR-4 | Security | Secrets in keychain; redaction in logs/exports; permission defaults safe (16). |
| NFR-5 | Privacy | No data to SamCode servers in v1 except opt-in anonymous telemetry and update checks. |
| NFR-6 | Portability | macOS 13+, Ubuntu 22.04+/Debian/Alpine, Windows 10+ (Windows Terminal), WSL2. Terminals: iTerm2, Terminal.app, Windows Terminal, GNOME Terminal, Alacritty, Kitty, WezTerm, Ghostty, VS Code terminal. |
| NFR-7 | Accessibility | Screen-reader-friendly plain mode (`--plain`), high-contrast themes, no colour-only meaning. |
| NFR-8 | Maintainability | ≥ 80 % coverage in `core`; public APIs documented; strict lint. |
| NFR-9 | Openness | All features usable with the user's own keys or local models; no feature requires SamCode Cloud. |
| NFR-10 | Internationalisation | UI strings in a catalogue (English v1; Hausa/Yoruba/French community translations P2). |

## 6. Business rules
1. SamCode never sends code anywhere except the model provider the user configured (and MCP servers the user added).
2. SamCode never commits, pushes, or deletes branches unless the user explicitly asks in the current turn.
3. Edits require a prior read of the current file version (FR-3.8).
4. Hard-deny commands (FR-4.6) can't be allowed by project config (prevents malicious repos).
5. Project-level config from a repo the user hasn't trusted is loaded in **restricted mode**: no hooks, no MCP auto-start, no permission relaxations, until the user trusts the folder (16 §3).
6. No feature may require a SamCode account in the open-source build (NFR-9).
7. Costs shown are estimates from the catalogue; provider invoices are the source of truth (shown in UI copy).

## 7. Assumptions
- Users bring their own keys or local models in v1.
- Terminal supports UTF-8; truecolor optional.
- ripgrep available or downloadable (fallback slower JS grep).
