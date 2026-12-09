# 01 — Project Overview & Introduction

**Product:** SamCode — open-source AI coding agent for the terminal (working codename)
**Licence:** MIT (client + core) · **Owner:** Samboy · Misnova Technologies Ltd · **Version:** Draft 1.0 · December 2026

---

## 1. The idea

SamCode is a program you run inside any project folder: type `samcode`, describe what you want ("add Paystack
checkout to this Laravel app", "why is this test failing?"), and an AI agent reads your code, plans, edits files,
runs commands and tests, and reports back. It works with **any model**: frontier models from Anthropic, OpenAI and
Google, hundreds more through OpenRouter, cheap fast models like DeepSeek, or free local models through Ollama.

It is **open source** (MIT), so developers can inspect it, trust it, extend it and contribute. Revenue comes later
from an optional hosted backend (SamCode Cloud: one account, one bill, all models, team features) — the same model
Kilo Code uses: MIT-licensed clients for VS Code, JetBrains and the terminal, with the gateway and cloud backend published separately as source-available code.

## 2. Why build it

| Driver | Explanation |
|---|---|
| **Market proof** | Open-source coding agents have huge adoption; Kilo describes itself as the most popular open-source coding agent with 500+ models across VS Code, JetBrains, CLI, Slack and Cloud. The category is real and growing. |
| **Model freedom** | Developers don't want lock-in to one AI company. Switching models mid-task is a selling point. |
| **Local market gap** | Nigerian/African developers struggle with dollar cards and expensive models. A great agent + cheap/local model support + (later) naira billing is a real wedge. |
| **Learning & brand** | Building it makes Samboy/Misnova credible in AI engineering; open source builds reputation and contributors. |
| **Platform** | The core engine (agent loop + tools + providers) can power other products later: a Laravel specialist agent, a web IDE on NovaNode, support agents. |

## 3. Personas

| Persona | Who | Needs |
|---|---|---|
| **Tunde** | Professional full-stack dev, Lagos, MacBook | Fast, reliable edits; uses Claude/GPT for hard tasks, cheaper models for simple ones; wants git-safe changes |
| **Amina** | CS student, Kano, Windows laptop, limited data | Free/cheap models (OpenRouter free tier, local Ollama), clear explanations, low token use |
| **Samboy (as user)** | Laravel + Next.js builder with many projects | Project rules, custom agents (e.g. "laravel-architect"), MCP for DB/docs, sessions he can resume |
| **CI bot** | GitHub Actions job | Headless `samcode run` that fixes lint errors or reviews PRs, JSON output, exit codes |
| **Contributor** | Open-source developer anywhere | Clean architecture, good docs, easy local setup, tests |

## 4. Capabilities (v1.0)

1. **Interactive TUI**: chat, streaming markdown, syntax-highlighted code, coloured diffs, tool-call cards, status bar with model, tokens, cost, context %.
2. **Agents/modes**: `build` (full access), `plan` (read-only, produces a plan), `ask` (Q&A, no edits), `debug`, `review`; custom agents in Markdown files; switch with Tab.
3. **Tools**: read, write, edit (exact replace + multi-edit), apply_patch, glob, grep, list, bash (with streaming output, background processes), web_fetch, web_search (provider or plugin), todo list, task (sub-agents), ask_user, LSP diagnostics (P1).
4. **Permissions**: allow/ask/deny rules per tool and pattern (e.g. `bash: { "git status": allow, "rm *": deny }`), session-level "always allow", YOLO mode with warnings.
5. **Any provider**: Anthropic, OpenAI, Google (Gemini API + Vertex), OpenRouter, Groq, DeepSeek, Mistral, xAI, Together, Fireworks, Azure OpenAI, Amazon Bedrock, Ollama, LM Studio, any OpenAI-compatible URL. Model picker with prices and context sizes.
6. **Context engineering**: `AGENTS.md` rules, `@file` mentions, image paste, auto-compaction, prompt caching where supported, token/cost budget per session.
7. **Sessions**: saved automatically, `--continue`, `/resume`, rename, export to Markdown/JSON, share link (P2, needs cloud).
8. **Checkpoints & undo**: every edit snapshotted; `/undo`, `/rewind` to any message; git-aware (never commits unless asked).
9. **Extensibility**: MCP servers (stdio + HTTP), custom slash commands, hooks (before/after tool, on stop), skills folders, plugin API (P1).
10. **Themes & settings**: 12 built-in themes (dark, light, high-contrast + popular palettes), custom theme JSON, full settings screen, keybinding customisation.
11. **Headless**: `samcode run "prompt"` with `--json`/stream-JSON output, exit codes; local HTTP server API + TypeScript SDK; GitHub Action.
12. **Distribution**: npm, standalone binaries (macOS/Linux/Windows), install script, Homebrew, Scoop/winget, Docker image, docs website.

## 5. Scope

**In scope v1.0:** everything in §4, macOS/Linux/Windows (native PowerShell + WSL), English UI.

**Non-goals v1.0** (later): VS Code/JetBrains extensions (architecture supports them, 14 §6), web UI, cloud accounts/billing/gateway (18), team sharing, mobile, voice input.

## 6. Technology summary

| Layer | Choice |
|---|---|
| Language | TypeScript 5 (strict), ESM, monorepo with **Bun workspaces** + Turborepo |
| Runtime | Bun for dev/build/binaries; Node ≥ 22 supported for `npm i -g` |
| TUI | Ink + `ink-*` components, `marked` + custom renderer, `shiki` (syntax highlight), `diff` |
| Model layer | Vercel AI SDK 7 (`streamText`, tools, MCP client) + `@ai-sdk/*` providers + `@openrouter/ai-sdk-provider` + OpenAI-compatible adapter |
| Model catalogue | Bundled `models.json` (prices, context, capabilities), refreshed from `models.dev`/provider APIs at runtime (cached) |
| Server | Hono HTTP server + SSE events (core engine), OpenAPI spec |
| Storage | JSON/JSONL files under `~/.local/share/samcode/` (sessions), `~/.config/samcode/` (config); SQLite (`bun:sqlite`/`better-sqlite3`) index for search (P1) |
| Validation | Zod schemas for config, tools, API |
| Search | ripgrep (bundled binary download on first use; JS fallback) |
| Tests | Vitest (unit/integration), `ink-testing-library`, Playwright-less PTY E2E via `node-pty`, agent evals harness |
| Docs | Astro Starlight site |

## 7. Milestones

| Milestone | Name | Exit test (done when…) | Estimate (1 dev) |
|---|---|---|---|
| **M0** | Foundation | Monorepo, CI, `samcode --version` binary on 3 OSes | 1 week |
| **M1** | Core loop | Headless `samcode run "create hello.ts and run it"` works with Anthropic + OpenAI + Gemini + OpenRouter + Ollama | 3 weeks |
| **M2** | Tools & permissions | All built-in tools + permission engine + checkpoints pass test suite | 3 weeks |
| **M3** | TUI | Full interactive TUI with streaming, diffs, dialogs, themes, keybindings | 4 weeks |
| **M4** | Context & sessions | Compaction, rules files, `@mentions`, resume, undo/rewind | 3 weeks |
| **M5** | Extensibility | MCP, custom agents, commands, hooks, skills | 3 weeks |
| **M6** | Headless & server | Server API, SDK, `run --json`, GitHub Action | 2 weeks |
| **M7** | Release v1.0 | Security review, evals ≥ target, docs site, all distribution channels live | 3 weeks |

Total ≈ **5–6 months** solo, ≈ 3 months with 3 developers. A useful **public beta can ship after M4** (≈ 3 months).

## 8. Success metrics

| Metric | Target (6 months after 1.0) |
|---|---|
| GitHub stars | 5,000 |
| Weekly active installs (opt-in telemetry) | 2,000 |
| Eval pass rate on internal benchmark (15 §5) with a top model | ≥ 70 % |
| Startup time (`samcode` to input ready) | ≤ 400 ms (binary), ≤ 800 ms (npm/Node) |
| Edit success rate (edits applied without retry) | ≥ 95 % |
| Crash-free sessions | ≥ 99.5 % |
| Contributors | 30 |

## 9. Risks (summary)

| Risk | Mitigation |
|---|---|
| Crowded market (Claude Code, Codex, Kilo, OpenCode, Cursor) | Differentiate: best multi-model UX, cost control, cheap/local-model tuning, Laravel/PHP excellence, Africa-friendly billing later |
| Provider API churn | AI SDK abstraction + provider adapters + nightly provider smoke tests |
| Agent quality varies by model | Per-model prompt variants and tool-format tweaks; evals per model family |
| Security (agent runs shell commands) | Permission engine, deny-lists, optional sandbox, prompt-injection defences (16) |
| Solo maintainer burnout | Good docs, contributor guide, triage labels, scoped roadmap |
