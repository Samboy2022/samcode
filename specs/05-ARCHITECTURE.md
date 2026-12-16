# 05 — Architecture

**Style:** client/server inside one process by default. A **core engine** (sessions, agent loop, tools, providers)
exposes a typed API + event stream; the **TUI** is one client. The same API can run as a local HTTP server
(`samcode serve`) for the SDK, editors, CI, and later the SamCode Cloud web app. This is the main design decision: it
keeps the TUI thin and makes every future surface (VS Code, web, cloud) a new client instead of a rewrite.

---

## 1. Architectural drivers

| Driver | Decision |
|---|---|
| Many surfaces later (TUI, VS Code, web, CI, cloud) | Core engine with a transport-agnostic API (in-process calls or HTTP + SSE) |
| Any provider | Model layer on Vercel AI SDK; provider adapters isolated in `core/provider` |
| Safety | Every tool call goes through one `PermissionEngine.check()` gate; no tool can bypass it |
| Resumability | Append-only session log; state is rebuilt from events |
| Extensibility | Registries (tools, providers, commands, agents, themes) with plugin hooks |
| Speed | Lazy-load providers, MCP and shiki; no network calls on the startup path |

## 2. Component diagram

```mermaid
flowchart TB
  subgraph CLI["packages/cli  (entry: samcode)"]
    ARGS["Arg parser (commander)"] --> MODE{"mode"}
  end
  MODE -->|interactive| TUI
  MODE -->|run/headless| HL["Headless runner (JSON/stream-JSON)"]
  MODE -->|serve| SRV
  subgraph TUI["packages/tui (Ink)"]
    APP["App + screens + dialogs"] --> CLIENT["CoreClient (in-process | HTTP)"]
  end
  HL --> CLIENT2["CoreClient (in-process)"]
  subgraph CORE["packages/core"]
    API["CoreAPI (typed)"]
    SRV["HTTP server (Hono) + SSE /events"] --> API
    API --> SM["SessionManager"]
    SM --> AR["AgentRunner (loop)"]
    AR --> CTX["ContextBuilder + Compactor"]
    AR --> PRV["ProviderRegistry → AI SDK"]
    AR --> TR["ToolRegistry"]
    TR --> PE["PermissionEngine"]
    TR --> CK["CheckpointStore"]
    TR --> MCP["McpManager"]
    AR --> HK["HookRunner"]
    SM --> ST["Storage (sessions JSONL, index)"]
    AR --> CT["CostTracker"]
    API --> CFG["ConfigService"]
    API --> PL["PluginHost"]
    BUS["EventBus"]
  end
  CLIENT --> API
  CLIENT2 --> API
  AR -. events .-> BUS -. SSE / callbacks .-> TUI
  PRV --> EXT1[("Anthropic · OpenAI · Google · OpenRouter · Ollama · …")]
  MCP --> EXT2[("MCP servers")]
```

## 3. Monorepo layout

```text
samcode-code/
├── package.json                  # bun workspaces, turbo scripts
├── turbo.json  bunfig.toml  tsconfig.base.json  biome.json
├── packages/
│   ├── core/                     # @samcode-code/core — the engine (no UI code)
│   │   └── src/
│   │       ├── api/              # CoreAPI interface, in-process impl, schemas (zod)
│   │       ├── server/           # Hono app, routes, SSE, auth token, OpenAPI
│   │       ├── session/          # SessionManager, Session, message types, titles
│   │       ├── agent/            # AgentRunner (loop), AgentRegistry, built-in agent prompts
│   │       ├── context/          # ContextBuilder, Compactor, RulesLoader, MentionResolver, tokenizer
│   │       ├── provider/         # ProviderRegistry, adapters, AuthStore, ModelCatalog, retry/fallback
│   │       ├── tool/             # ToolRegistry + one folder per tool (read, edit, bash, …)
│   │       ├── permission/       # PermissionEngine, rule matcher, hard-deny list, trust store
│   │       ├── checkpoint/       # CheckpointStore (shadow git)
│   │       ├── mcp/              # McpManager, transports, OAuth
│   │       ├── hooks/            # HookRunner
│   │       ├── plugin/           # PluginHost, plugin API types
│   │       ├── config/           # ConfigService, schema, loaders, managed settings
│   │       ├── storage/          # paths, JSONL writer, session index (sqlite P1)
│   │       ├── cost/             # CostTracker, budgets, currency
│   │       ├── telemetry/        # opt-in anonymous events
│   │       ├── bus/              # EventBus + event type definitions
│   │       └── util/             # logger (redacting), fs, shell detection, ripgrep locator
│   ├── tui/                      # @samcode-code/tui — Ink app
│   │   └── src/{app.tsx, screens/, components/, dialogs/, theme/, keybinds/, hooks/, i18n/}
│   ├── cli/                      # @samcode-code/cli — bin "samcode"; commands; bundles core+tui
│   ├── sdk/                      # @samcode/sdk — typed HTTP/SSE client
│   ├── plugin/                   # @samcode-code/plugin — public plugin types & helpers
│   └── models/                   # @samcode-code/models — bundled model catalogue + updater
├── apps/
│   ├── docs/                     # Astro Starlight docs site (samcode.dev/docs)
│   └── web/                      # landing page (samcode.dev)
├── integrations/
│   └── github-action/            # samcode-code/action
├── evals/                        # agent benchmark tasks + harness (15)
├── scripts/                      # build-binaries.ts, release.ts, gen-schema.ts
└── .github/workflows/            # ci.yml, release.yml, nightly.yml
```

Dependency rule: `cli → tui → sdk|core-types`; `cli → core`; `core` never imports `tui`. Enforced by `dependency-cruiser`.

## 4. Core classes and interfaces (canonical names)

```ts
interface CoreAPI {
  // sessions
  createSession(opts: { cwd: string; agent?: string; model?: ModelRef; title?: string }): Promise<SessionInfo>;
  listSessions(q?: { cwd?: string; limit?: number }): Promise<SessionInfo[]>;
  getSession(id: string): Promise<SessionDetail>;
  prompt(sessionId: string, input: UserInput): Promise<TurnHandle>;      // starts a turn
  interrupt(sessionId: string): Promise<void>;
  answerPermission(requestId: string, answer: PermissionAnswer): Promise<void>;
  answerQuestion(requestId: string, answer: string | string[]): Promise<void>;
  undo(sessionId: string): Promise<void>;
  rewind(sessionId: string, messageId: string, opts: { files: boolean; conversation: boolean }): Promise<void>;
  compact(sessionId: string, focus?: string): Promise<void>;
  setModel(sessionId: string, model: ModelRef): Promise<void>;
  setAgent(sessionId: string, agent: string): Promise<void>;
  exportSession(id: string, format: 'md' | 'json'): Promise<string>;
  // catalogue & config
  listProviders(): Promise<ProviderInfo[]>; listModels(provider?: string): Promise<ModelInfo[]>;
  listAgents(): Promise<AgentInfo[]>; listCommands(): Promise<CommandInfo[]>;
  getConfig(): Promise<ResolvedConfig>; updateConfig(scope: ConfigScope, patch: object): Promise<void>;
  mcpStatus(): Promise<McpServerStatus[]>;
  // folder trust (08 §3.5; added by D29)
  getTrust(cwd: string): Promise<TrustState>;   // trusted | untrusted (with the deciding folder) | unknown
  setTrust(folder: string, trusted: boolean): Promise<void>;
  revokeTrust(cwd: string): Promise<string | undefined>;
  // events
  subscribe(filter: EventFilter, cb: (e: SamCodeEvent) => void): Unsubscribe;
}
```

| Class | Responsibility |
|---|---|
| `SessionManager` | create/load/list sessions; one `Session` object per open session; writes via `Storage` |
| `Session` | messages, parts, state machine (§7.1), current agent/model, todo list, cost totals |
| `AgentRunner` | runs one turn: build context → stream model → dispatch tools → loop (07) |
| `AgentRegistry` | built-in + custom agents (Markdown files) + plugin agents |
| `ContextBuilder` | assembles system prompt, rules, environment info, tools, history window |
| `Compactor` | summarises history when the window fills (07 §5) |
| `ProviderRegistry` | provider adapters → AI SDK `LanguageModel` instances; fallback chain |
| `ModelCatalog` | model metadata, prices, capabilities |
| `AuthStore` | keys/tokens in OS keychain (`@napi-rs/keyring`) or encrypted file |
| `ToolRegistry` | tool definitions, schemas, executors, renderers' metadata |
| `PermissionEngine` | rule resolution, ask flow, session grants, hard denies, folder trust |
| `CheckpointStore` | shadow-git snapshots per tool call, undo/rewind |
| `McpManager` | start/connect MCP servers, list tools, call tools, OAuth |
| `HookRunner` | run configured hook commands, interpret exit codes/JSON |
| `PluginHost` | load plugins, sandbox their registration calls, emit lifecycle events |
| `ConfigService` | load/merge/validate/watch config layers (10) |
| `CostTracker` | per step/turn/session/day usage + budgets |
| `EventBus` | typed pub/sub; the SSE endpoint serialises it |

## 5. Data model

```ts
type ModelRef = `${string}/${string}`;           // 'anthropic/claude-sonnet-5-5'
interface SessionInfo { id: string; title: string; cwd: string; createdAt: string; updatedAt: string;
  agent: string; model: ModelRef; status: 'active' | 'idle' | 'archived'; cost: CostTotals; parentId?: string; }

interface Message { id: string; sessionId: string; role: 'user' | 'assistant' | 'system_note';
  createdAt: string; agent: string; model?: ModelRef; parts: Part[]; usage?: Usage; finish?: FinishReason; }

type Part =
  | { type: 'text'; text: string }
  | { type: 'reasoning'; text: string; redacted?: boolean; providerMeta?: unknown }
  | { type: 'file'; path: string; mime: string; range?: [number, number] }     // @mentions
  | { type: 'image'; data: string; mime: string }
  | { type: 'tool_call'; callId: string; tool: string; input: unknown; state: ToolCallState;
      output?: string; error?: string; meta?: { diff?: string; exitCode?: number; truncatedPath?: string };
      startedAt?: string; endedAt?: string; checkpointId?: string }
  | { type: 'compaction'; summary: string; replacedMessageIds: string[] }
  | { type: 'step_start' | 'step_finish'; usage?: Usage };

interface Usage { input: number; output: number; cacheRead: number; cacheWrite: number; reasoning: number; costUsd: number; }
type ToolCallState = 'requested' | 'asking' | 'allowed' | 'denied' | 'running' | 'completed' | 'failed' | 'cancelled';
```

### 5.1 Storage layout (XDG on Linux/macOS; `%APPDATA%`/`%LOCALAPPDATA%` on Windows)
```text
~/.config/samcode/            config.jsonc, AGENTS.md, agents/, commands/, themes/, skills/, plugins/, keybinds.jsonc
~/.local/share/samcode/
  projects/<project-hash>/
    sessions/<session-id>.jsonl      # append-only event log (one JSON per line)
    sessions/index.json              # session metadata (P1: sqlite index for search)
    checkpoints/                     # shadow git repo (bare) for this project
    trust.json                       # folder trust decision
  logs/samcode-YYYY-MM-DD.log           # redacted debug logs
  cache/models.json  cache/ripgrep/  cache/mcp/
~/.local/state/samcode/       input-history.jsonl, update-check.json
```
`<project-hash>` = sha256 of the absolute project root (first 16 hex chars) + a readable slug.

## 6. Events (`SamCodeEvent`, serialised over SSE as `event: <type>`)

`session.created` · `session.updated` · `message.created` · `message.part.delta` (streaming text/reasoning) ·
`message.completed` · `tool.requested` · `permission.asked` · `permission.answered` · `tool.started` ·
`tool.output` (streaming bash output) · `tool.completed` · `todo.updated` · `question.asked` · `turn.completed` ·
`turn.failed` · `cost.updated` · `compaction.started|completed` · `mcp.status` · `config.changed` · `checkpoint.created` · `error`.

Each event: `{ type, sessionId?, at, data }`. Clients reconstruct UI state from events only.

## 7. State machines

### 7.1 Turn
| From | Event | To |
|---|---|---|
| idle | `prompt()` | streaming |
| streaming | model requests tool(s) | tool_pending_permission (if any ask) / tool_running |
| tool_pending_permission | all answered | tool_running (allowed ones) |
| tool_running | all tools finished | streaming (next step) |
| streaming | finish reason `stop` and no tool calls | done → idle |
| any active | `interrupt()` | interrupted → idle |
| any active | unrecoverable provider error | error → idle |
| any active | budget limit | budget_exceeded → idle |

### 7.2 Tool call
`requested → asking? → allowed | denied → running → completed | failed | cancelled` (denied returns a tool result explaining the denial + user feedback to the model).

### 7.3 MCP server
`disabled | connecting → connected | needs_auth | failed` (auto-retry with backoff, max 3, then `failed` until `/mcp reconnect`).

## 8. Process model

- Default: one process; TUI and core in-process (`InProcessCoreClient`), so no port is opened.
- `samcode serve`: core only, HTTP on `127.0.0.1:<port>` with a random bearer token written to `~/.local/state/samcode/server.json` (0600). Remote binding requires `--host` + explicit `--allow-remote` and a token.
- `samcode --attach <url>`: TUI connected to a running server (e.g. on a remote dev box).
- Tools that run commands spawn child processes; long ones may run in background (`bash` background mode) and are killed on session close unless `persist: true`.

## 9. Cross-cutting concerns

| Concern | Approach |
|---|---|
| Logging | `pino`-style JSON logger to file; secrets redacted by key name and value pattern (`sk-…`, `AIza…`) |
| Errors | `SamCodeError { code, message, hint, cause }`; catalogue in `core/util/errors.ts` |
| Cancellation | `AbortSignal` passed through model calls, tools, MCP calls, hooks |
| Concurrency | One active turn per session; parallel read-only tools within a step (max 8) |
| Config hot reload | `ConfigService` watches files; emits `config.changed`; themes/keybinds/permissions apply live |
| Time | All timestamps ISO-8601 UTC in storage; local time in UI |

## 10. Extension points (summary; detail in 12)
Tools, providers, agents, slash commands, themes, hooks, skills, MCP servers, plugins (`register({ tools, providers, commands, themes, on })`).

## 11. Future surfaces (designed for, not built in v1)
- **VS Code / JetBrains extension:** spawns `samcode serve` and renders a webview client using `@samcode/sdk`.
- **Web app (SamCode Cloud):** same API, remote sessions running in cloud sandboxes.
- **Cloud gateway provider:** `samcode/*` model refs routed to the hosted gateway (18).
