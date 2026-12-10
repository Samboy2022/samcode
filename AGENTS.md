> **Before any task, follow `BUILD-PLAN.md` §1 (mandatory spec reading + checklist marking).**

# AGENTS.md — SamCode repository

Context for AI coding agents (Claude Code, SamCode itself, Kilo, Cursor…) working on this repo. Specs live in `specs/00–18` (decision D2).

## What this is
SamCode: an MIT-licensed terminal coding agent that works with any model provider. TypeScript, Bun workspaces.
`packages/core` = engine (sessions, agent loop, tools, permissions, providers, MCP, server). `packages/tui` = Ink UI.
`packages/cli` = `samcode` binary. The TUI talks to core **only** through `CoreAPI`/`CoreClient`.

## Golden rules
1. **Every tool call goes through `PermissionEngine.check()`.** Never execute a side effect from a tool without it. Never weaken hard denies (`core/src/permission/hard-deny.ts`) without a security review.
2. **`core` never imports `tui`.** UI state comes from events only (05 §6).
3. **Names are canonical** (05 §4, 10). Don't invent synonyms for classes, events, config keys or statuses.
4. **Config schema changes** go through Zod in `core/src/config/schema.ts`, then `bun run gen:schema`, plus a migration if a key is renamed.
5. **Prompt or tool-description changes** need an eval comparison (`bun run evals --suite quick`) in the PR.
6. **No network on the startup path.** Lazy-load providers, MCP, shiki.
7. **Never log secrets.** Use the redacting logger; never `console.log` in library code.
8. **Windows is first-class.** Use `path` helpers, test pwsh + git-bash, no POSIX-only assumptions.

## Commands
> `test:e2e`, `evals` and `gen:schema` arrive in later phases (Build Plan Tasks 4.x, 8.x, 4.1). Until Phase 4, `bun run dev` launches the frozen prototype UI in `packages/legacy/`. Don't add features there.
```
bun install
bun run dev            # run CLI from source (uses SAMCODE_DATA_DIR=.samcode-dev)
bun run test           # unit + integration (mock model)
bun run test:e2e       # PTY end-to-end
bun run typecheck && bun run lint
bun run build          # npm bundle + binary for this OS
bun run evals -- --suite quick --model <provider/model>
bun run changeset      # every user-facing change needs one
```

## Testing
Use `MockLanguageModel` scripts for loop behaviour (15 §2). Golden tests for edit matching, bash splitting, permission resolution and theme rendering. Add a test for every bug fix.

## Style
TypeScript strict, ESM, no default exports (except plugin entry points), Zod for all external input, `SamCodeError` with `code`/`hint` for user-facing errors, `AbortSignal` threaded through anything async that can be cancelled. Small files (< 400 lines), one tool per folder under `core/src/tool/`.

## Where things are
Agent loop `core/src/agent/runner.ts` · prompts `core/src/agent/prompts/` · tools `core/src/tool/*` · permissions `core/src/permission/` · providers `core/src/provider/` · config `core/src/config/` · server `core/src/server/` · TUI components `tui/src/components/` · themes `tui/src/theme/themes/`.
