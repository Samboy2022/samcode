# SamCode — Open-Source AI Coding Agent · Specification Pack

> **Working codename:** SamCode (after SamCode Rock), CLI command `samcode`. Check npm, GitHub and trademark availability before launch; renaming only touches package names and headers.
> **What it is:** an open-source (MIT) terminal coding agent, like Claude Code, Kilo CLI or OpenCode. It reads, writes and runs code in your project using **any AI model from any provider** (Anthropic, OpenAI, Google Gemini, OpenRouter, Groq, DeepSeek, Mistral, xAI, Ollama/LM Studio local models, and any OpenAI-compatible endpoint). It has a polished themed TUI, advanced settings, MCP support, custom agents, sessions with checkpoints, and a headless mode for CI.
> **Later:** a hosted backend ("SamCode Cloud": accounts, a model gateway, naira/dollar billing, team features). v1 is designed so that backend can plug in without rewrites (see 18).
> **Status:** Draft v1.0 · December 2026 · Owner: Samboy (Misnova Technologies Ltd)

---

## Files

| # | File | Read it when… |
|---|---|---|
| 00 | `00-README.md` | First: map + glossary + version targets |
| 01 | `01-PROJECT-OVERVIEW.md` | Why, who, scope, milestones, stack |
| 02 | `02-PRD.md` | Exact requirements (FR/NFR IDs), business rules |
| 03 | `03-DESIGN-SYSTEM.md` | Themes, colours, typography in the terminal, components, keybindings |
| 04 | `04-EPICS-AND-STORIES.md` | Planning and implementing work |
| 05 | `05-ARCHITECTURE.md` | Big picture: packages, client/server split, data flow, state machines |
| 06 | `06-DEPLOYMENT-AND-DEV-SETUP.md` | Repo setup, CI, releases to npm/Homebrew/Scoop/winget/binaries, docs site |
| 07 | `07-AGENT-LOOP-AND-CONTEXT.md` | The loop, prompts, compaction, token budgets, sub-agents |
| 08 | `08-TOOLS-PERMISSIONS-AND-SANDBOX.md` | Every built-in tool, edit algorithm, permission engine, sandboxing |
| 09 | `09-PROVIDERS-AND-MODELS.md` | Multi-provider layer, model catalogue, auth, cost tracking |
| 10 | `10-CONFIGURATION-AND-SETTINGS.md` | Config files, full settings schema, precedence |
| 11 | `11-TUI-SCREENS-AND-COMMANDS.md` | Every screen, dialog, slash command and CLI flag |
| 12 | `12-EXTENSIBILITY.md` | MCP, custom agents, custom commands, hooks, skills, plugins |
| 13 | `13-SESSIONS-CHECKPOINTS-AND-GIT.md` | Persistence, resume, undo/checkpoints, git integration |
| 14 | `14-HEADLESS-SERVER-AND-INTEGRATIONS.md` | `samcode run`, local server API, SDK, GitHub Action, editor protocol |
| 15 | `15-TESTING-AND-EVALS.md` | Unit/integration/E2E tests and agent quality evals |
| 16 | `16-SECURITY-AND-PRIVACY.md` | Threat model, secrets, prompt injection, telemetry rules |
| 17 | `17-OPEN-SOURCE-GOVERNANCE.md` | Licence, contribution flow, community, release policy |
| 18 | `18-CLOUD-BACKEND-AND-BILLING-ROADMAP.md` | The future hosted backend, gateway and billing, with the v1 hooks for it |
| — | `AGENTS.md` | Put in the repo root: context for AI agents (including SamCode itself) working on this codebase |

**Source of truth for names:** `05-ARCHITECTURE.md` §4 (packages, classes, events) and 10 (config keys). Other files use those names verbatim.

## Glossary

| Term | Meaning |
|---|---|
| **Session** | One conversation with the agent in one project directory. Has an id, messages, checkpoints, cost. |
| **Turn** | One user message and everything the agent does until it stops and waits again. |
| **Step** | One model call inside a turn (a turn has many steps when tools are used). |
| **Tool** | A function the model may call: `read`, `edit`, `bash`, `grep`… |
| **Permission** | The decision `allow` / `ask` / `deny` for a tool call, from rules + the user's answers. |
| **Agent** (or mode) | A named profile: system prompt + allowed tools + model + permissions. Built-ins: `build`, `plan`, `ask`, `debug`, `review`. Users can add their own. |
| **Sub-agent** | An agent started by another agent through the `task` tool, with its own fresh context. |
| **Provider** | A company/endpoint that serves models: `anthropic`, `openai`, `google`, `openrouter`, `ollama`… |
| **Model ref** | `provider/model-id`, e.g. `anthropic/claude-sonnet-5-5`, `openrouter/deepseek/deepseek-chat`. |
| **Compaction** | Summarising older parts of a session when it approaches the context window limit. |
| **Checkpoint** | A snapshot of changed files before an edit, so the user can undo (`/undo`, `/rewind`). |
| **Rules file** | `AGENTS.md` (also reads `CLAUDE.md`, `.cursorrules`) with project instructions loaded into the prompt. |
| **MCP** | Model Context Protocol: standard way to plug external tools/data servers into the agent. |
| **Core server** | The local engine process (HTTP + SSE API) that runs sessions. The TUI is one client of it. |
| **SamCode Cloud** | Future hosted backend: accounts, model gateway, billing, sync (18). Not in v1. |

## Version targets (verified December 2026 — re-check at kickoff)

| Thing | Target | Note |
|---|---|---|
| Language | TypeScript 5.x strict, ESM | |
| Runtime | **Bun** (dev, build, standalone binaries) + **Node.js ≥ 22** (npm install path) | `bun build --compile` cross-compiles single-file executables for macOS, Linux, Windows; binaries are ~50–90 MB because they embed the runtime |
| Model layer | **Vercel AI SDK 7** (`ai` + `@ai-sdk/*` providers) | Provider-agnostic API for text, structured output and tool calling; built-in MCP client support |
| MCP | Spec **2026-07-28** (stateless core) + backwards compatibility with 2025-11-25 servers | Old HTTP+SSE transport is deprecated → support stdio + Streamable HTTP |
| TUI | **Ink** (React for terminals) | You already know React from Next.js |
| Reference products | Kilo CLI (MIT, a fork of OpenCode), OpenCode, Claude Code, Codex CLI, Aider | Study, don't copy code without respecting licences (17) |
