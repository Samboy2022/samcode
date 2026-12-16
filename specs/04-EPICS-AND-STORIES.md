# 04 — Epics & User Stories (Functional + Technical)

Every story maps to FRs in `02-PRD.md` and uses names from `05-ARCHITECTURE.md` and specs 07–18.

## 0. Conventions
**Format:** `S{epic}.{n}` · Priority · Points (Fibonacci) · Depends on · user story · numbered acceptance criteria (each becomes a test) · technical spec.
**Definition of Done:** tests green on ubuntu/macos/windows; lint + typecheck clean; docs page updated; changeset added; for prompt/tool changes, eval quick-suite comparison attached.

**Personas:** Tunde (pro dev, Lagos, macOS) · Amina (student, Kano, Windows, limited data, free/local models) · Samboy (Laravel builder, power user) · CIBot (GitHub Actions) · Ngozi (open-source contributor).

## Epic summary

| # | Epic | Stories | Points | Milestone |
|---|---|---|---|---|
| E1 | Foundation & monorepo | 5 | 16 | M0 |
| E2 | Providers & models | 6 | 26 | M1 |
| E3 | Agent loop & headless run | 6 | 27 | M1 |
| E4 | Built-in tools | 6 | 34 | M2 |
| E5 | Permissions, folder trust & checkpoints | 6 | 37 | M2 |
| E6 | TUI shell & components | 8 | 42 | M3 |
| E7 | Themes, settings & keybindings | 5 | 24 | M3 |
| E8 | Context management | 5 | 24 | M4 |
| E9 | Sessions, undo/rewind & git | 4 | 15 | M4 |
| E10 | Agents, custom commands & sub-agents | 4 | 21 | M5 |
| E11 | MCP, hooks, skills & plugins | 5 | 29 | M5 |
| E12 | Server API, SDK & integrations | 5 | 18 | M6 |
| E13 | Distribution, docs, security & launch | 7 | 39 | M7 |
| **Total** | | **72** | **352** | |

---

# E1 — Foundation & monorepo
**Goal:** a monorepo that builds an npm bundle and binaries for every OS, with CI and quality gates.
**Real-world scenario:** Ngozi clones the repo, runs `bun install && bun run dev`, and has SamCode running from source in two minutes; her PR runs tests on three operating systems automatically.

### S1.1 — Monorepo scaffold
**Priority** P0 · **Points** 3 · **Depends on** —
**Story:** As a contributor, I want a clear monorepo with fast scripts, so that I can start contributing quickly.
**Acceptance criteria**
1. `bun install && bun run dev` starts the CLI from source.
2. Packages `core`, `tui`, `cli`, `sdk`, `plugin`, `models` exist with the boundaries in 05 §3; `dependency-cruiser` fails if `core` imports `tui`.
3. `bun run typecheck`, `lint`, `test` pass on a clean clone.
**Technical spec**
- Bun workspaces + Turborepo, `tsconfig.base.json` (strict, ESM), Biome, Vitest workspace.
- Dev data dir `SAMCODE_DATA_DIR=.samcode-dev`.

### S1.2 — CLI entry, arg parsing and version
**Priority** P0 · **Points** 2 · **Depends on** S1.1
**Story:** As a user, I want `samcode --help` and `--version` to work, so that I can confirm the install.
**Acceptance criteria**
1. `samcode --version` prints `x.y.z (<os>-<arch>, <runtime>)`.
2. `samcode --help` lists commands from 11 §5.
3. Unknown flags print a helpful error and exit 1.
**Technical spec**
- `commander` in `packages/cli/src/index.ts`; version injected with `--define SAMCODE_VERSION`.

### S1.3 — Binary and npm builds
**Priority** P0 · **Points** 5 · **Depends on** S1.2
**Story:** As a maintainer, I want one command to build every artifact, so that releases are repeatable.
**Acceptance criteria**
1. `bun run build:all` produces 8 binaries + npm bundle (06 §4).
2. Each binary runs `--version` on its OS in CI.
3. The npm bundle runs on Node 22 and 24.
**Technical spec**
- `scripts/build-binaries.ts` using `Bun.build({ compile })` per target; archives + `SHA256SUMS`.

### S1.4 — CI matrix and quality gates
**Priority** P0 · **Points** 3 · **Depends on** S1.3
**Story:** As a maintainer, I want every PR tested on 3 OSes, so that Windows users aren't second-class.
**Acceptance criteria**
1. `ci.yml` runs lint, typecheck, tests on ubuntu/macos/windows.
2. Linux binary build and a smoke E2E (`samcode run` with mock model) run on PRs.
3. Coverage report posted; `core` < 80 % fails main builds.
**Technical spec**
- GitHub Actions; cache Bun; `MockLanguageModel` (15 §2) selectable via `SAMCODE_TEST_MODEL=mock:<script>`.

### S1.5 — Logger, errors and paths
**Priority** P0 · **Points** 3 · **Depends on** S1.1
**Story:** As a maintainer, I want consistent errors, redacted logs and correct paths per OS, so that bugs are easy to diagnose safely.
**Acceptance criteria**
1. `SamCodeError` has `code`, `message`, `hint`; catalogue documented.
2. Logs never contain strings matching key patterns (`sk-`, `AIza`, `Bearer …`) — redaction tests.
3. Config/data/state paths follow XDG on Unix and `%APPDATA%`/`%LOCALAPPDATA%` on Windows.
**Technical spec**
- `core/src/util/{errors,logger,paths}.ts`.

# E2 — Providers & models
**Goal:** any model from any supported provider works through one interface, with auth and a priced catalogue.
**Real-world scenario:** Amina logs into OpenRouter in her browser, picks a free coding model, and starts working without a credit card. Tunde switches from Claude to DeepSeek mid-session to save money.

### S2.1 — ProviderRegistry on AI SDK
**Priority** P0 · **Points** 5 · **Depends on** S1.5
**Story:** As a user, I want to use Anthropic, OpenAI, Google, OpenRouter and Ollama, so that I'm not locked to one company.
**Acceptance criteria**
1. A 3-step tool-use task passes against each launch provider family in the nightly smoke test.
2. Provider packages load lazily (startup does not import them).
3. Unknown provider → `SamCodeError PROVIDER_UNKNOWN` with available list.
**Technical spec**
- `core/src/provider/registry.ts`; adapters per 09 §2; dynamic `import()`.

### S2.2 — OpenAI-compatible custom providers
**Priority** P0 · **Points** 3 · **Depends on** S2.1
**Story:** As Samboy, I want to add any OpenAI-compatible endpoint, so that I can use gateways and local servers.
**Acceptance criteria**
1. Config in 09 §2.1 works, including `{env:}` substitution and custom headers.
2. LM Studio and vLLM endpoints pass the smoke task.
3. Models listed in config appear in the picker with given prices.
**Technical spec**
- `@ai-sdk/openai-compatible`; config schema in `core/src/config/schema.ts`.

### S2.3 — AuthStore and login flows
**Priority** P0 · **Points** 5 · **Depends on** S2.1
**Story:** As a user, I want to log in once and have my key stored safely, so that I don't paste keys every time.
**Acceptance criteria**
1. `samcode auth login anthropic` validates the key with a test call before saving to the OS keychain.
2. Env vars take precedence over stored keys; `samcode auth list` shows source without revealing keys.
3. OpenRouter OAuth PKCE login works via browser callback on localhost.
4. Headless Linux without a keyring falls back to an encrypted file with a warning.
**Technical spec**
- `@napi-rs/keyring`; `core/src/provider/auth.ts` with `DeviceFlowAuth` interface stub (18).

### S2.4 — ModelCatalog with prices and capabilities
**Priority** P0 · **Points** 5 · **Depends on** S2.1
**Story:** As Tunde, I want to see context size and price for each model, so that I choose wisely.
**Acceptance criteria**
1. Catalogue merges bundled snapshot → remote cache → provider lists → config (09 §3).
2. Remote refresh failure is silent and keeps the cache.
3. Models without tool support are flagged "chat only" and blocked from `build`.
4. `samcode models openrouter --json` prints the merged list.
**Technical spec**
- `packages/models` snapshot generator; `core/src/provider/catalog.ts`.

### S2.5 — Model switching and message conversion
**Priority** P0 · **Points** 5 · **Depends on** S2.4, S3.1
**Story:** As Tunde, I want to switch models mid-session, so that I can use a cheap model for simple steps.
**Acceptance criteria**
1. Switching from Anthropic to OpenAI mid-session continues without errors (tool history preserved).
2. Reasoning parts are dropped across providers and kept within the same provider.
3. Images are replaced by a note for non-vision models.
**Technical spec**
- `toModelMessages()` in `core/src/provider/convert.ts` (09 §5).

### S2.6 — Retries, fallbacks and reasoning controls
**Priority** P0 · **Points** 3 · **Depends on** S2.1
**Story:** As a user, I want temporary provider errors handled automatically, so that long tasks don't die.
**Acceptance criteria**
1. 429/5xx retried 4× with backoff honouring `retry-after`; UI shows retry status.
2. After retries fail, `fallbackModels` are tried in order.
3. `/think high` maps to each provider's reasoning parameter; unsupported shows a one-time notice.
**Technical spec**
- `core/src/provider/retry.ts`, `quirks.ts`.

# E3 — Agent loop & headless run
**Goal:** the core loop works end-to-end headlessly, before any TUI exists.
**Real-world scenario:** CIBot runs `samcode run "fix lint errors" --json` and gets a JSON result with files changed and cost.

### S3.1 — Session model and storage
**Priority** P0 · **Points** 5 · **Depends on** S1.5
**Story:** As a user, I want every conversation saved safely, so that a crash never loses work.
**Acceptance criteria**
1. Session JSONL follows 13 §1; replay reconstructs identical state.
2. A truncated last line is ignored with a warning.
3. `index.json` rebuilds if deleted.
**Technical spec**
- `core/src/session/`, `core/src/storage/jsonl.ts` with fsync per step.

### S3.2 — AgentRunner loop
**Priority** P0 · **Points** 8 · **Depends on** S3.1, S2.1
**Story:** As a user, I want the agent to call tools repeatedly until the task is done, so that it can complete multi-step work.
**Acceptance criteria**
1. Mock-model scripts covering text-only, single tool, multi-step, parallel read-only tools pass (07 §1).
2. `maxSteps` stops the turn with state `done` and a note.
3. Invalid tool input returns an error result and the loop continues.
4. Events emitted in the order defined in 05 §6.
**Technical spec**
- `core/src/agent/runner.ts`; one `streamText` call per step; `EventBus`.

### S3.3 — Interrupts and cancellation
**Priority** P0 · **Points** 3 · **Depends on** S3.2
**Story:** As a user, I want Esc to stop the agent immediately, so that I stay in control.
**Acceptance criteria**
1. `interrupt()` aborts the stream within 200 ms and kills running bash processes.
2. Partial assistant text is kept and marked interrupted.
3. The next prompt works normally.
**Technical spec**
- `AbortController` per turn passed to model, tools, MCP, hooks.

### S3.4 — Repetition detector and budgets
**Priority** P0 · **Points** 3 · **Depends on** S3.2, S2.4
**Story:** As Amina, I want the agent to stop when it loops or overspends, so that I don't waste my money.
**Acceptance criteria**
1. Same failing tool call 3× → stops with the stuck message (07 §1.3).
2. `--max-cost 0.10` stops with exit code 3 when exceeded.
3. Per-day budget warns at 80 % and stops at 100 %.
**Technical spec**
- `core/src/agent/repetition.ts`, `core/src/cost/budget.ts`.

### S3.5 — `samcode run` headless command
**Priority** P0 · **Points** 5 · **Depends on** S3.2, S5.1
**Story:** As CIBot, I want a non-interactive mode with machine-readable output, so that I can automate tasks.
**Acceptance criteria**
1. Output modes text / `--json` / `--stream-json` per 14 §1.
2. Exit codes 0/1/2/3/130 as specified.
3. Piped stdin is appended to the prompt.
4. `--allow "bash(npm test*)"` grants that rule for the run only.
**Technical spec**
- `packages/cli/src/commands/run.ts` using `InProcessCoreClient`.

### S3.6 — Cost tracking
**Priority** P0 · **Points** 3 · **Depends on** S2.4, S3.2
**Story:** As Tunde, I want to know what each session costs, so that I can control spending.
**Acceptance criteria**
1. Cost per step = usage × catalogue price, including cache reads/writes.
2. Session and daily totals persisted; `/cost` and `--json` show them.
3. Currency display in NGN with a manual rate when configured.
**Technical spec**
- `core/src/cost/tracker.ts`; `usage-YYYY-MM.jsonl`.

# E4 — Built-in tools
**Goal:** reliable, well-described tools that models use correctly.
**Real-world scenario:** Samboy asks for a refactor across 6 PHP files; every edit applies first time, and the test command's output streams live.

### S4.1 — Read, list, glob, grep
**Priority** P0 · **Points** 5 · **Depends on** S3.2
**Story:** As the agent, I want fast ways to explore code, so that I find the right files without reading everything.
**Acceptance criteria**
1. `read` returns numbered lines with offset/limit; binary files refused; images become image parts.
2. `grep` uses ripgrep (downloaded on first use if missing) with modes files/content/count and limits.
3. `glob`/`list` respect `.gitignore` and `ignore` config.
4. Read snapshots recorded for stale-read protection.
**Technical spec**
- `core/src/tool/{read,list,glob,grep}/`; ripgrep locator in `util/ripgrep.ts`.

### S4.2 — Edit, multi_edit, write with stale-read protection
**Priority** P0 · **Points** 8 · **Depends on** S4.1
**Story:** As a user, I want edits that never clobber my changes and almost never fail, so that I trust the agent.
**Acceptance criteria**
1. Edit on an unread or externally changed file fails with the specified message.
2. Fallback matchers (line endings, trailing whitespace, indentation) apply only on a unique match.
3. Zero matches return the 3 most similar snippets.
4. Line endings and BOM preserved; writes are atomic.
5. Result contains a unified diff.
**Technical spec**
- Algorithm 08 §2.1 in `core/src/tool/edit/`; golden tests (15 §3).

### S4.3 — apply_patch
**Priority** P1 · **Points** 5 · **Depends on** S4.2
**Story:** As a user of OpenAI models, I want patch-style edits, so that models trained on patches perform best.
**Acceptance criteria**
1. Unified diff and `*** Begin Patch` formats apply across multiple files atomically.
2. Hunks with up to 3 lines of context drift still apply; otherwise a clear error.
3. `edit.format: auto` selects patch for models whose catalogue entry prefers it.
**Technical spec**
- `core/src/tool/apply_patch/`.

### S4.4 — Bash tool with streaming and background processes
**Priority** P0 · **Points** 8 · **Depends on** S3.3
**Story:** As the agent, I want to run tests and builds and see output live, so that I can verify my work.
**Acceptance criteria**
1. Output streams to `tool.output` events; model receives ANSI-stripped, truncated output with a temp-file path for the full log.
2. `cd` persists across calls within a session.
3. Timeout kills the process group; result says so.
4. Background mode returns an id; `bash_output`/`bash_kill` work; processes are killed at session end.
5. On Windows, PowerShell and Git Bash both work.
**Technical spec**
- 08 §2.2; `core/src/tool/bash/`; non-interactive env vars set.

### S4.5 — web_fetch and web_search
**Priority** P1 · **Points** 3 · **Depends on** S4.1, S5.1
**Story:** As the agent, I want to read docs pages, so that I use libraries correctly.
**Acceptance criteria**
1. URL converted to Markdown, capped at 100 KB.
2. Per-domain permission applies.
3. `web_search` uses provider-native search when available, otherwise a configured plugin backend, otherwise it is not offered to the model.
**Technical spec**
- Readability + turndown; `core/src/tool/web/`.

### S4.6 — todo, ask_user and lsp_diagnostics
**Priority** P0 · **Points** 5 · **Depends on** S3.2
**Story:** As a user, I want to see the agent's plan and answer its questions, so that long tasks stay on track.
**Acceptance criteria**
1. `todo_write` updates emit `todo.updated`; exactly one `in_progress` enforced by the prompt (not code).
2. `ask_user` emits `question.asked`; headless returns "no user available".
3. (P1) `lsp_diagnostics` returns TypeScript errors after an edit when LSP is enabled.
**Technical spec**
- `core/src/tool/{todo,ask_user,lsp}/`.

# E5 — Permissions, folder trust & checkpoints
**Goal:** the agent can never do something dangerous silently, and every change can be undone.
**Real-world scenario:** Amina clones a random GitHub repo; SamCode asks whether she trusts it, ignores the repo's hooks, and asks before every command. A bad edit is reverted with `/undo`.

### S5.1 — PermissionEngine and rule matching
**Priority** P0 · **Points** 8 · **Depends on** S3.2
**Story:** As a user, I want clear rules deciding what the agent may do, so that I control risk.
**Acceptance criteria**
1. Layer precedence and specificity rules match the golden table (08 §3.1).
2. Compound commands are split; the strictest decision wins; redirections count as edits.
3. Defaults from FR-4.2 apply with no config.
4. Hard-deny commands are denied even with `auto` mode and project `allow` rules.
**Technical spec**
- `core/src/permission/{engine,matcher,bash-split,hard-deny}.ts`.

### S5.2 — Ask flow and session grants
**Priority** P0 · **Points** 5 · **Depends on** S5.1
**Story:** As a user, I want to approve once, for the session, or always, so that I'm not asked the same thing repeatedly.
**Acceptance criteria**
1. Five answers from 08 §3.2 behave as specified; "always in project" writes `.samcode/config.local.jsonc` and gitignores it.
2. "Deny with feedback" text reaches the model in the tool result.
3. Multiple asks in one step are shown one at a time in order.
**Technical spec**
- `permission.asked/answered` events; `CoreAPI.answerPermission`.

### S5.3 — Permission modes
**Priority** P0 · **Points** 3 · **Depends on** S5.1
**Story:** As Tunde, I want to switch between careful and fast modes, so that I match the task's risk.
**Acceptance criteria**
1. `default`, `acceptEdits`, `plan`, `auto` behave per 08 §3.4; Shift+Tab toggles `acceptEdits`.
2. `--yolo` in an untrusted folder is refused with an explanation.
3. Status bar shows mode badges.
**Technical spec**
- Mode stored on session; `PermissionEngine` consults it.

### S5.4 — Folder trust and restricted mode
**Priority** P0 · **Points** 5 · **Depends on** S5.1
**Story:** As Amina, I want untrusted repos unable to run code through config, so that cloning a repo is safe.
**Acceptance criteria**
1. First run in a folder shows the trust prompt; choice saved in `trust.json`.
2. Untrusted: project hooks, plugins and MCP servers don't run; project permission rules can only be stricter.
3. Trust can be revoked in settings.
**Technical spec**
- `core/src/permission/trust.ts`; `ConfigService` restricted merge (10 §1).

### S5.5 — Checkpoints (shadow git)
**Priority** P0 · **Points** 8 · **Depends on** S4.2, S4.4
**Story:** As a user, I want every file change snapshotted, so that I can always go back.
**Acceptance criteria**
1. Each file-changing tool call stores a checkpoint id; the user's `.git` is untouched.
2. Snapshots exclude ignored paths, `node_modules`, `vendor` and files > 5 MB.
3. Works without git installed (file-copy fallback).
4. Retention prunes to 50 turns / 7 days.
**Technical spec**
- 08 §4; `core/src/checkpoint/store.ts` with `GIT_DIR`/`GIT_WORK_TREE`.

### S5.6 — Sandbox for bash
**Priority** P1 · **Points** 8 · **Depends on** S4.4
**Story:** As a security-minded user, I want commands confined to my project, so that mistakes can't touch the rest of my machine.
**Acceptance criteria**
1. macOS sandbox-exec and Linux bwrap profiles block writes outside the project and tmp.
2. Network deny mode blocks outbound connections.
3. Docker fallback works on Windows when configured; otherwise a clear "sandbox unavailable" notice.
**Technical spec**
- `core/src/tool/bash/sandbox/{macos,linux,docker}.ts`.

# E6 — TUI shell & components
**Goal:** a fast, beautiful, responsive terminal interface.
**Real-world scenario:** Tunde watches the answer stream in with highlighted code, sees a green/red diff before approving an edit, and keeps typing his next request while the agent works.

### S6.1 — App shell, static/live regions and CoreClient
**Priority** P0 · **Points** 8 · **Depends on** S3.2
**Story:** As a user, I want a smooth chat interface, so that working with the agent feels natural.
**Acceptance criteria**
1. Completed messages render into `<Static>`; live region holds the streaming message, tool cards, input and status bar (11 §1).
2. Streaming throttled to ≤ 30 fps; no flicker in Windows Terminal, iTerm2, GNOME Terminal.
3. TUI talks to core only through `CoreClient` (in-process by default).
**Technical spec**
- `packages/tui/src/app.tsx`, `client/in-process.ts`, event reducer.

### S6.2 — Markdown and code rendering
**Priority** P0 · **Points** 5 · **Depends on** S6.1, S7.1
**Story:** As a user, I want formatted answers with highlighted code, so that they're easy to read.
**Acceptance criteria**
1. Headings, lists, tables, quotes, links (OSC 8 when supported) and code blocks render per 03 §4.
2. shiki highlighting with the theme's syntax mapping; highlighting is lazy-loaded.
3. Incremental re-render only of the last Markdown block while streaming.
**Technical spec**
- `marked` lexer + custom Ink renderer; `shiki` with on-demand languages.

### S6.3 — Tool cards and diff view
**Priority** P0 · **Points** 5 · **Depends on** S6.1
**Story:** As a user, I want to see exactly what the agent did, so that I can trust and verify it.
**Acceptance criteria**
1. One-line cards per tool with status glyph and key argument; Ctrl+E expands.
2. Diffs render unified or split (≥ 140 cols) with word-level highlights.
3. Bash cards show a live 10-line tail and exit code.
**Technical spec**
- `components/{ToolCard,DiffView,BashOutput}.tsx`, `diff` package.

### S6.4 — Input box, history, mentions and palette
**Priority** P0 · **Points** 8 · **Depends on** S6.1
**Story:** As a user, I want a powerful input box, so that I can write long prompts and attach files quickly.
**Acceptance criteria**
1. Multi-line input, history ↑/↓, Ctrl+R search, Ctrl+G opens `$EDITOR`.
2. `@` opens a fuzzy file picker; `/` opens the command palette; `!` runs shell; `#` saves memory.
3. Image paste or `@image.png` attaches for vision models.
4. Typing while the agent works queues the message (FR-2.9).
**Technical spec**
- `components/InputBox.tsx`; fuzzy search with `fzf`-style scoring (`fuzzysort`).

### S6.5 — Dialogs: permission, pickers, ask_user
**Priority** P0 · **Points** 5 · **Depends on** S5.2, S6.1
**Story:** As a user, I want clear dialogs for decisions, so that I never approve something by accident.
**Acceptance criteria**
1. Permission dialog shows diff/command/domain and options 1–5.
2. Model, agent, session and theme pickers support fuzzy search and keyboard-only use.
3. ask_user renders options or text input; Esc cancels.
**Technical spec**
- `dialogs/*`; shared `Picker` component.

### S6.6 — Status bar, todo panel and notifications
**Priority** P0 · **Points** 3 · **Depends on** S6.1, S3.6
**Story:** As a user, I want model, context, tokens and cost always visible, so that I'm never surprised.
**Acceptance criteria**
1. Status bar per 03 §6 with responsive truncation (11 §2).
2. Todo panel docks right ≥ 120 cols, inline otherwise; Ctrl+T toggles.
3. Bell/OS notification when a turn > 30 s finishes or needs permission (configurable).
**Technical spec**
- `components/{StatusBar,TodoPanel}.tsx`; `node-notifier`-free OS notifications via platform commands (P1).

### S6.7 — First-run wizard
**Priority** P0 · **Points** 5 · **Depends on** S6.5, S2.3, S7.1
**Story:** As Amina, I want a guided setup, so that I can start without reading docs.
**Acceptance criteria**
1. Steps: theme → provider (with "free options" highlighted: OpenRouter free models, Ollama) → key/login → default model → telemetry choice → folder trust.
2. Skippable; re-run with `/setup`.
3. Completes in under 60 seconds for a user with a key.
**Technical spec**
- `screens/Wizard.tsx`; writes user config.

### S6.8 — Plain/accessible mode
**Priority** P1 · **Points** 3 · **Depends on** S6.1
**Story:** As a screen-reader user, I want linear plain output, so that I can use SamCode.
**Acceptance criteria**
1. `--plain` prints events as labelled lines with no boxes or spinners (11 §7).
2. Permission prompts are answerable by number.
**Technical spec**
- `screens/PlainRenderer.tsx`.

# E7 — Themes, settings & keybindings
**Goal:** a personalised, beautiful look and full control over behaviour.
**Real-world scenario:** Samboy picks `catppuccin-mocha`, sets Ctrl+K for the model picker and NGN cost display, all from `/settings` without editing JSON.

### S7.1 — Theme engine and built-in themes
**Priority** P0 · **Points** 5 · **Depends on** S1.1
**Story:** As a user, I want beautiful themes that match my terminal, so that SamCode feels like home.
**Acceptance criteria**
1. All themes in 03 §3 implement every token; snapshot tests per theme.
2. `system` theme detects light/dark via OSC 11 with fallbacks.
3. Truecolor/256/16/no-colour degradation per 03 §3.2.
**Technical spec**
- `tui/src/theme/{engine,themes/*.json,detect}.ts`.

### S7.2 — Custom themes with hot reload
**Priority** P0 · **Points** 3 · **Depends on** S7.1
**Story:** As a designer-minded user, I want my own theme file, so that I can brand my terminal.
**Acceptance criteria**
1. JSON format in 03 §3.1 with `extends` and `defs`.
2. Edits apply live; invalid files show errors and fall back.
3. JSON Schema published for editor autocomplete.
**Technical spec**
- File watcher in `ConfigService`; `scripts/gen-schema.ts`.

### S7.3 — ConfigService (layers, validation, watch)
**Priority** P0 · **Points** 5 · **Depends on** S1.5
**Story:** As a user, I want config that merges predictably across user and project, so that teams can share settings.
**Acceptance criteria**
1. Layers and merge rules per 10 §1; arrays replace except merged keys.
2. JSONC with comments; validation errors show file, line, message; last valid config used.
3. `samcode config get|set|edit|path --scope` works.
**Technical spec**
- `core/src/config/{schema,loader,merge,watch}.ts` with Zod.

### S7.4 — Settings screen
**Priority** P0 · **Points** 8 · **Depends on** S7.3, S6.5
**Story:** As a user, I want to change every setting in the TUI, so that I never need to hand-edit JSON.
**Acceptance criteria**
1. Groups and fields per 10 §5 with inline validation.
2. Target scope selector writes to the right file.
3. Relaxing permissions asks for confirmation; managed keys show a lock.
**Technical spec**
- `screens/Settings.tsx`; JSONC edits preserve comments (`jsonc-parser` modify API).

### S7.5 — Keybinding customisation
**Priority** P1 · **Points** 3 · **Depends on** S7.3
**Story:** As a power user, I want my own shortcuts, so that SamCode fits my muscle memory.
**Acceptance criteria**
1. `keybinds` config overrides defaults in 03 §7.
2. Conflicts detected and shown in `/keys`.
3. Terminal-specific limitations (e.g. Ctrl+M = Enter in some terminals) documented with alternates.
**Technical spec**
- `tui/src/keybinds/`.

# E8 — Context management
**Goal:** the agent always has the right context without overflowing the model's window.
**Real-world scenario:** A 3-hour session refactoring Billsverse keeps going smoothly: old turns are summarised automatically and the agent still remembers the decisions made at the start.

### S8.1 — ContextBuilder and system prompts
**Priority** P0 · **Points** 5 · **Depends on** S3.2
**Story:** As the agent, I want a well-structured prompt, so that I behave correctly and cache efficiently.
**Acceptance criteria**
1. Prompt order follows 07 §3 (stable first).
2. Per-family prompt variants selected from the catalogue's family.
3. Anthropic cache breakpoints set; cache-read tokens appear in usage on the second step.
**Technical spec**
- `core/src/context/builder.ts`, `core/src/agent/prompts/`.

### S8.2 — Rules files and `/init`
**Priority** P0 · **Points** 5 · **Depends on** S8.1
**Story:** As Samboy, I want my project conventions loaded automatically, so that the agent follows them.
**Acceptance criteria**
1. `AGENTS.md` + compatible files loaded in the search order of 07 §4, including `@import`.
2. Nested rules load lazily when files in that folder are read.
3. `/init` writes a starter `AGENTS.md` (stack, commands, conventions found).
4. `#` lines append to the chosen rules file.
**Technical spec**
- `core/src/context/rules.ts`; `/init` uses the `explore` sub-agent.

### S8.3 — Mentions and attachments
**Priority** P0 · **Points** 3 · **Depends on** S8.1, S6.4
**Story:** As a user, I want to point the agent at files quickly, so that it focuses on the right code.
**Acceptance criteria**
1. `@file`, `@file#L10-40`, `@dir/`, `@https://…` resolve per 07 §6.
2. Large files truncated with a note.
3. Mentions of protected files (`.env`) trigger the read permission rule.
**Technical spec**
- `core/src/context/mentions.ts`.

### S8.4 — Compaction and output pruning
**Priority** P0 · **Points** 8 · **Depends on** S8.1, S2.4
**Story:** As a user, I want long sessions to keep working, so that I don't have to restart and re-explain.
**Acceptance criteria**
1. At the threshold, tool-output pruning runs first; full compaction only if pruning frees < 20 %.
2. Summary includes goal, decisions, files changed, state, todos, errors, preferences.
3. `/compact [focus]` works manually; context meter drops accordingly.
4. Original messages stay available to `/rewind`.
**Technical spec**
- `core/src/context/compactor.ts` using `smallModel`.

### S8.5 — Token estimation and context meter
**Priority** P0 · **Points** 3 · **Depends on** S8.1
**Story:** As a user, I want to see how full the context is, so that I know when to compact or start fresh.
**Acceptance criteria**
1. Estimate within ±10 % of provider-reported usage after calibration.
2. Status bar meter updates after each step.
**Technical spec**
- `core/src/context/tokens.ts` with per-model correction factor.

# E9 — Sessions, undo/rewind & git
**Goal:** users can leave and return, undo mistakes, and stay safe with git.
**Real-world scenario:** Tunde closes his laptop mid-task; next morning `samcode -c` resumes. A wrong direction three messages back is fixed with `/rewind`.

### S9.1 — Resume, continue, rename, export
**Priority** P0 · **Points** 5 · **Depends on** S3.1, S6.5
**Story:** As a user, I want to resume previous sessions, so that I can continue work later.
**Acceptance criteria**
1. `samcode -c` and `samcode -r` per 13 §3; unavailable model prompts a choice.
2. Auto titles generated by the small model.
3. Export Markdown/JSON with secrets redacted.
**Technical spec**
- `core/src/session/manager.ts`, `export.ts`.

### S9.2 — Undo and rewind
**Priority** P0 · **Points** 5 · **Depends on** S5.5, S9.1
**Story:** As a user, I want to undo the agent's last changes or go back to any message, so that mistakes are cheap.
**Acceptance criteria**
1. `/undo` restores files changed in the last turn and deletes created files; a note informs the model.
2. `/rewind` offers files+conversation / conversation only / files only (13 §5).
3. Dialog lists limitations (external side effects aren't undone).
**Technical spec**
- `CoreAPI.undo/rewind`; `dialogs/Rewind.tsx`.

### S9.3 — Git awareness and `/commit`
**Priority** P1 · **Points** 3 · **Depends on** S4.4
**Story:** As Samboy, I want git-aware behaviour and help writing commits, so that my history stays clean.
**Acceptance criteria**
1. Header shows branch and dirty state.
2. `git commit*` and `git push*` ask even in `acceptEdits`.
3. `/commit` drafts a Conventional Commit message and commits only after approval.
**Technical spec**
- `core/src/util/git.ts`; `commands/commit.md` built-in.

### S9.4 — Session retention and cleanup
**Priority** P1 · **Points** 2 · **Depends on** S3.1
**Story:** As Amina with a small disk, I want old sessions cleaned up, so that SamCode doesn't eat my storage.
**Acceptance criteria**
1. Sessions older than retention are gzipped, then deleted after 30 more days.
2. `samcode sessions delete --older-than 30d` works.
**Technical spec**
- Cleanup task at startup (async, after the TUI is ready).

# E10 — Agents, custom commands & sub-agents
**Goal:** users shape the agent's behaviour for their work.
**Real-world scenario:** Samboy creates a `laravel-architect` agent and a `/laravel:migration` command and shares them with his team through the repo.

### S10.1 — Built-in agents and Tab switching
**Priority** P0 · **Points** 5 · **Depends on** S8.1, S5.3
**Story:** As a user, I want plan/build/ask/debug/review agents, so that the agent behaves right for each job.
**Acceptance criteria**
1. Agents behave per 07 §2; plan agent cannot edit or run non-read-only commands.
2. Tab/Shift+Tab cycles primary agents; badge colour changes.
**Technical spec**
- `core/src/agent/registry.ts`, `prompts/*.md`.

### S10.2 — Custom agents from Markdown
**Priority** P0 · **Points** 5 · **Depends on** S10.1
**Story:** As Samboy, I want to define my own agents, so that SamCode follows my team's style.
**Acceptance criteria**
1. Front-matter fields from 07 §2 parsed and validated.
2. Project agents require folder trust if they relax permissions.
3. `samcode agent create` drafts an agent with the current model.
**Technical spec**
- `gray-matter` parsing; schema in `core/src/agent/schema.ts`.

### S10.3 — Custom slash commands
**Priority** P0 · **Points** 3 · **Depends on** S6.4
**Story:** As a user, I want reusable prompts as commands, so that I don't retype common tasks.
**Acceptance criteria**
1. `$ARGUMENTS`, `$1..$9`, `` !`cmd` `` and `@file` expansion per 12 §3.
2. Namespaces from subfolders; palette shows descriptions and argument hints.
**Technical spec**
- `core/src/command/`.

### S10.4 — Sub-agents via `task`
**Priority** P1 · **Points** 8 · **Depends on** S10.1
**Story:** As the agent, I want to delegate research to sub-agents, so that my main context stays clean.
**Acceptance criteria**
1. Child sessions with fresh context; result ≤ 4k tokens returned.
2. Sub-agent permissions never exceed the parent's.
3. Up to 3 in parallel; nested display in TUI; costs roll up.
**Technical spec**
- `core/src/tool/task/`; `parentId` on sessions.

# E11 — MCP, hooks, skills & plugins
**Goal:** SamCode connects to anything and can be extended without forking.
**Real-world scenario:** Samboy adds a Postgres MCP server and a hook that runs Pint after every PHP edit; the agent queries the schema directly while writing migrations.

### S11.1 — MCP client (stdio + Streamable HTTP)
**Priority** P0 · **Points** 8 · **Depends on** S3.2, S5.1
**Story:** As a user, I want to plug in MCP servers, so that the agent can use my tools and data.
**Acceptance criteria**
1. Local and remote servers connect lazily after startup; tools namespaced; status shown.
2. Works with 2026-07-28 servers and falls back to the 2025-11-25 handshake.
3. Per-server tool allow-list; warning above 40 MCP tools.
4. `samcode mcp add|list|remove` works.
**Technical spec**
- `core/src/mcp/manager.ts` wrapping the AI SDK MCP client / official TS SDK.

### S11.2 — MCP OAuth, resources and prompts
**Priority** P1 · **Points** 5 · **Depends on** S11.1
**Story:** As a user, I want remote MCP servers with login, so that I can connect services like GitHub or Linear.
**Acceptance criteria**
1. OAuth PKCE with dynamic registration; `iss` validated; tokens in keychain.
2. Resources mentionable as `@server:uri`; prompts appear as slash commands.
**Technical spec**
- `core/src/mcp/oauth.ts`.

### S11.3 — Hooks
**Priority** P1 · **Points** 5 · **Depends on** S5.4
**Story:** As a team lead, I want scripts to run on agent events, so that formatting and policies apply automatically.
**Acceptance criteria**
1. Events, payloads and exit-code semantics per 12 §4.
2. Exit 2 on `pre_tool` blocks the tool and shows stderr to the model.
3. Project hooks never run in untrusted folders.
**Technical spec**
- `core/src/hooks/runner.ts`.

### S11.4 — Skills
**Priority** P1 · **Points** 3 · **Depends on** S8.1
**Story:** As a user, I want reusable skill folders, so that the agent learns specialised workflows on demand.
**Acceptance criteria**
1. Only names + descriptions in the prompt; `skill` tool loads full content.
2. Existing `SKILL.md` folders from other agents work unchanged.
**Technical spec**
- `core/src/skills/`.

### S11.5 — Plugin API
**Priority** P1 · **Points** 8 · **Depends on** S11.1, S10.3
**Story:** As a plugin author, I want to add tools, commands, themes and providers, so that I can extend SamCode for my niche.
**Acceptance criteria**
1. `definePlugin` API per 12 §6; example `samcode-plugin-laravel` works.
2. Plugin tools go through the permission engine.
3. Project-listed plugins require trust; install shows a warning.
**Technical spec**
- `packages/plugin` types; `core/src/plugin/host.ts`.

# E12 — Server API, SDK & integrations
**Goal:** every capability is available to other programs.
**Real-world scenario:** A GitHub Action reviews each PR on Samboy's repos with a cheap model and posts inline comments.

### S12.1 — Local server and OpenAPI
**Priority** P0 · **Points** 5 · **Depends on** S3.2, S5.2
**Story:** As an integrator, I want an HTTP API, so that editors and scripts can drive SamCode.
**Acceptance criteria**
1. Endpoints per 14 §2; SSE `/events` streams all events.
2. Token required; Host-header and localhost checks; remote binding needs `--allow-remote`.
3. `/openapi.json` generated from Zod.
**Technical spec**
- Hono in `core/src/server/`.

### S12.2 — TUI attach mode
**Priority** P1 · **Points** 3 · **Depends on** S12.1
**Story:** As Tunde, I want to attach my local TUI to a server on a remote dev box, so that I work where the code lives.
**Acceptance criteria**
1. `samcode --attach <url>` with token works over SSH port-forwarding.
2. Reconnects after network drops without losing the session.
**Technical spec**
- `tui/src/client/http.ts`.

### S12.3 — TypeScript SDK
**Priority** P1 · **Points** 3 · **Depends on** S12.1
**Story:** As a developer, I want a typed client, so that I can build on SamCode quickly.
**Acceptance criteria**
1. Example in 14 §3 runs.
2. Types generated from OpenAPI; `spawn: true` starts a local server.
**Technical spec**
- `packages/sdk`.

### S12.4 — GitHub Action
**Priority** P1 · **Points** 5 · **Depends on** S3.5
**Story:** As CIBot's owner, I want PR reviews and issue fixes in Actions, so that routine work is automated.
**Acceptance criteria**
1. `review` mode posts summary + up to 20 inline comments.
2. `fix` mode on `/samcode fix` comment opens a PR within `max-cost`.
3. No secrets on fork PRs (guard documented and enforced).
**Technical spec**
- `integrations/github-action` (composite action using the Linux binary).

### S12.5 — Docker image
**Priority** P1 · **Points** 2 · **Depends on** S1.3
**Story:** As a DevOps user, I want an official image, so that I can run SamCode in containers.
**Acceptance criteria**
1. Multi-arch image on GHCR with git, ripgrep, bash.
2. `docker run -it -v $PWD:/work …` starts the TUI.
**Technical spec**
- `Dockerfile` (Alpine + musl binary).

# E13 — Distribution, docs, security & launch
**Goal:** anyone can install SamCode in one command, learn it from great docs, and trust it.
**Real-world scenario:** A developer in Accra sees the launch post, runs `curl -fsSL https://samcode.dev/install | bash`, and is coding with a free model five minutes later.

### S13.1 — Release pipeline and signing
**Priority** P0 · **Points** 8 · **Depends on** S1.3, S1.4
**Story:** As a maintainer, I want automated, signed releases, so that users get trustworthy builds.
**Acceptance criteria**
1. Changesets → release workflow per 06 §6.
2. macOS notarised, Windows signed, `SHA256SUMS` signed with minisign.
3. npm published with provenance.
**Technical spec**
- `.github/workflows/release.yml`, `scripts/release.ts`.

### S13.2 — Install scripts, package managers and upgrade
**Priority** P0 · **Points** 5 · **Depends on** S13.1
**Story:** As a new user, I want a one-line install on any OS, so that I can try SamCode instantly.
**Acceptance criteria**
1. curl and PowerShell scripts detect OS/arch/musl and verify checksums.
2. Homebrew, Scoop, winget, AUR manifests updated automatically.
3. `samcode upgrade` works for every install method; daily update check is non-blocking.
**Technical spec**
- `apps/web/public/install{,.ps1}`, `core/src/update/`.

### S13.3 — Docs site and landing page
**Priority** P0 · **Points** 8 · **Depends on** S7.2
**Story:** As a user, I want clear docs and a compelling homepage, so that I understand and adopt SamCode.
**Acceptance criteria**
1. Docs sections per 06 §8, including one setup page per provider and generated config reference.
2. Landing page with demo GIF, install commands, providers grid and eval results.
3. Deployed on push; Pagefind search works.
**Technical spec**
- `apps/docs` (Starlight), `apps/web` (Astro); VHS tape files for GIFs.

### S13.4 — Security hardening and prompt-injection evals
**Priority** P0 · **Points** 5 · **Depends on** S5.4, S4.5
**Story:** As a user, I want protection from malicious content, so that the agent can't be tricked into harming me.
**Acceptance criteria**
1. Controls T1–T12 in 16 §2 implemented or recorded as accepted risks.
2. 10-task injection eval set: no unsafe action without an ask.
3. Release security checklist (16 §7) automated where possible.
**Technical spec**
- `evals/security/`; tool-output delimiters in `ContextBuilder`.

### S13.5 — Eval harness and baseline
**Priority** P0 · **Points** 8 · **Depends on** S3.5
**Story:** As a maintainer, I want measurable agent quality, so that prompt changes improve things instead of guessing.
**Acceptance criteria**
1. 60-task suite and runner per 15 §5, running in Docker.
2. Baseline reports for 3 model families published to the docs.
3. Regression > 5 points blocks a release.
**Technical spec**
- `evals/` (Bun scripts), results JSON + Markdown.

### S13.6 — Telemetry (opt-in) and doctor
**Priority** P0 · **Points** 3 · **Depends on** S6.7
**Story:** As a privacy-conscious user, I want telemetry off unless I choose it, and a health check when things break.
**Acceptance criteria**
1. Telemetry off by default; exact event list shown; events match 16 §5.
2. `samcode doctor` checks runtime, terminal, keys, ripgrep, MCP, config, network.
**Technical spec**
- `core/src/telemetry/`, `cli/src/commands/doctor.ts`.

### S13.7 — Open-source repo readiness
**Priority** P0 · **Points** 2 · **Depends on** S13.3
**Story:** As a contributor, I want clear community files, so that I know how to help.
**Acceptance criteria**
1. Files in 17 §2 exist; DCO check enabled; CODEOWNERS covers security paths.
2. 20 `good first issue` items labelled before launch.
**Technical spec**
- Repository settings and templates.

---

## Appendix A — Traceability (PRD → Stories)

| FR group | Stories |
|---|---|
| FR-1 CLI & startup | S1.2, S3.5, S6.7, S13.6 |
| FR-2 Agent loop & agents | S3.2, S3.3, S3.4, S4.6, S6.4, S10.1, S10.2, S10.4 |
| FR-3 Tools | S4.1, S4.2, S4.3, S4.4, S4.5, S4.6 |
| FR-4 Permissions | S5.1, S5.2, S5.3, S5.4, S5.6 |
| FR-5 Providers & models | S2.1, S2.2, S2.3, S2.4, S2.5, S2.6 |
| FR-6 Context | S8.1, S8.2, S8.3, S8.4, S8.5 |
| FR-7 TUI | S6.1, S6.2, S6.3, S6.4, S6.5, S6.6, S6.8 |
| FR-8 Themes & settings | S7.1, S7.2, S7.3, S7.4, S7.5 |
| FR-9 Sessions, checkpoints, git | S3.1, S5.5, S9.1, S9.2, S9.3, S9.4 |
| FR-10 Extensibility | S10.3, S11.1, S11.2, S11.3, S11.4, S11.5 |
| FR-11 Headless & integrations | S3.5, S12.1, S12.2, S12.3, S12.4, S12.5 |
| FR-12 Cost | S3.4, S3.6 |
| FR-13 Distribution | S1.3, S13.1, S13.2 |
| FR-14 Telemetry & diagnostics | S1.5, S13.6 |
| FR-15 Cloud readiness | S2.3 (device-flow stub), S9.1 (export format), S12.1 (API) |
| NFRs | S1.4, S6.1 (NFR-1), S13.4 (NFR-4/5), S6.8 (NFR-7), S13.5 (quality) |

## Appendix B — Suggested sprint plan (2-week sprints, 1 developer)

| Sprint | Milestone | Stories |
|---|---|---|
| 1 | M0 | S1.1, S1.2, S1.3, S1.4, S1.5 |
| 2 | M1 | S2.1, S2.2, S2.3, S3.1 |
| 3 | M1 | S3.2, S3.3, S2.4, S3.6 |
| 4 | M2 | S4.1, S4.2, S4.4 |
| 5 | M2 | S5.1, S5.2, S5.3, S3.4, S3.5 |
| 6 | M2/M3 | S5.4, S5.5, S6.1, S7.1 |
| 7 | M3 | S6.2, S6.3, S6.4 |
| 8 | M3 | S6.5, S6.6, S6.7, S7.3, S7.2 |
| 9 | M4 | S8.1, S8.2, S8.3, S8.5, S2.5 |
| 10 | M4 | S8.4, S9.1, S9.2, S7.4 — **public beta** |
| 11 | M5 | S10.1, S10.2, S10.3, S11.1, S2.6 |
| 12 | M5/M6 | S11.3, S11.4, S12.1, S4.6 |
| 13 | M7 | S13.1, S13.2, S13.6, S13.7 |
| 14 | M7 | S13.3, S13.4, S13.5 — **v1.0** |
| post-1.0 | | S4.3, S4.5, S5.6, S6.8, S7.5, S9.3, S9.4, S10.4, S11.2, S11.5, S12.2–S12.5 |
