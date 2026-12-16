# Changelog

All notable changes to SamCode are managed with [Changesets](https://github.com/changesets/changesets) and documented here.

## Unreleased

### Highlights (Phases 1–8)
- Multi-provider agent engine (`packages/core`) supporting 16+ providers, streaming, retries, fallbacks, reasoning budgets, and cost tracking.
- Built-in tools (`read`, `edit`, `multi_edit`, `write`, `bash`, `glob`, `grep`, `ls`, `todo_write`, `todo_read`, `ask_user`, `skill`), permission engine with compound bash splitting and hard-deny list, folder trust, and shadow-git checkpoints.
- Ink terminal UI (`packages/tui`) with 13 WCAG-AA built-in themes + live custom themes, Markdown + lazy Shiki syntax highlighting, split/unified diffs, `/settings`, first-run wizard, inline & fullscreen modes.
- Context & sessions: cache-friendly prompt builder, `AGENTS.md` rules + `/init`, `@mentions`, two-stage compaction, cross-provider model switching, resume/export, `/undo` & `/rewind`.
- Extensibility: built-in & custom Markdown agents, custom slash commands, MCP client (stdio + Streamable HTTP), lifecycle hooks, and skills.
- Integrations: local HTTP + SSE server (`samcode serve`) with OpenAPI 3.1.0, `@samcode/sdk` TypeScript client, and composite GitHub Action (`review` + `/samcode fix`).
- Release & readiness: 60-task eval harness + 10 prompt-injection security evals, release/nightly workflows, install scripts (`install`, `install.ps1`), `samcode doctor`, `samcode upgrade`, `samcode uninstall`, opt-in telemetry, docs site, and landing page.
