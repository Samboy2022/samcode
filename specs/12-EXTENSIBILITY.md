# 12 — Extensibility: MCP, Custom Agents, Commands, Hooks, Skills, Plugins

Code: `packages/core/src/{mcp,hooks,plugin,agent}/`, public types in `packages/plugin/`.

---

## 1. MCP (Model Context Protocol)

### 1.1 Protocol support
- MCP **2026-07-28** introduced a stateless core: each request carries its protocol version, client identity and capabilities in `_meta`, and the old HTTP+SSE transport is now formally deprecated in favour of Streamable HTTP. SamCode's client sends 2026-07-28 requests and **falls back** to the 2025-11-25 initialize handshake when a server rejects the new version (many servers will lag).
- Transports: **stdio** (local command) and **Streamable HTTP** (remote). Legacy SSE accepted read-only with a deprecation warning.
- Features used: tools (→ agent tools), resources (→ `@server:resource` mentions), prompts (→ slash commands `/mcp__server__prompt`), elicitation (→ ask_user dialog), roots (project dir).
- Prefer the AI SDK's MCP client integration where it covers our needs; wrap it in `McpManager` for lifecycle, auth and status.

### 1.2 Config
```jsonc
"mcp": {
  "filesystem-docs": { "type": "local", "command": ["npx", "-y", "@modelcontextprotocol/server-filesystem", "./docs"], "env": {}, "enabled": true, "timeoutMs": 30000 },
  "github": { "type": "remote", "url": "https://api.githubcopilot.com/mcp/", "headers": { "Authorization": "Bearer {env:GITHUB_TOKEN}" } },
  "linear": { "type": "remote", "url": "https://mcp.linear.app/mcp", "oauth": true }
}
```
CLI: `samcode mcp add github --url https://…`, `samcode mcp add db -- npx -y @some/mcp-postgres $DATABASE_URL`.

### 1.3 Lifecycle and rules
- Servers start **lazily** after the TUI is interactive (never block startup); status in `/mcp` and status bar (`MCP 3/4`).
- Tool names namespaced `mcp__<server>__<tool>`; descriptions truncated to 1,024 chars; total MCP tool count warning at > 40 (too many tools hurts model quality) with a per-server tool allow-list option `"tools": ["create_issue","search"]`.
- Permissions: MCP tools default `ask` (08 §3).
- OAuth: authorization-code + PKCE with dynamic client registration when supported; tokens in keychain; validate `iss` in auth responses (OAuth mix-up protection).
- Untrusted folders: project-defined MCP servers don't auto-start (16 §3).

## 2. Custom agents
Markdown + front-matter (07 §2) in `~/.config/samcode/agents/` or `.samcode/agents/`. `samcode agent create` interactive generator (asks purpose → drafts prompt with the current model → saves). Validation: unknown tools/permission keys → warning; agent permission can only be **stricter** than the session's managed/hard rules.

## 3. Custom slash commands
`~/.config/samcode/commands/<name>.md` or `.samcode/commands/<name>.md` (subfolders create namespaces: `.samcode/commands/laravel/migration.md` → `/laravel:migration`).
```md
---
description: Create a Laravel migration and model for a new entity
agent: build
model: anthropic/claude-sonnet-5-5
argument-hint: <EntityName> [fields]
---
Create a migration, Eloquent model, factory and Pest test for $ARGUMENTS.
Current migrations: !`ls database/migrations | tail -5`
Follow conventions in @docs/CONVENTIONS.md.
```
- `$ARGUMENTS`, `$1..$9` positional; `` !`cmd` `` runs a shell command at expansion time (subject to bash permission rules; shown to user); `@file` attaches.

## 4. Hooks
Config `hooks.<event>: [{ match?, command, timeoutMs?, blocking? }]`. Events: `session_start`, `user_prompt`, `pre_tool`, `post_tool`, `stop`, `notification`, `pre_compact`.
- Input: JSON on stdin `{ event, sessionId, cwd, tool?, input?, output?, prompt? }`; env vars `SAMCODE_EVENT`, `SAMCODE_TOOL`, `SAMCODE_FILE_PATHS`, `SAMCODE_SESSION_ID`.
- Exit 0 → continue (stdout JSON may add `{ "context": "…" }` for `user_prompt`/`session_start`); exit 2 → **block** with stderr shown to the model (pre_tool) or user; other non-zero → warning, continue.
- Typical uses: auto-format after edits, run linters, block edits to `migrations/` older than a date, desktop notification on stop.
- Hooks never run in untrusted folders (project-defined) and run with a timeout (default 60 s).

## 5. Skills
A skill = folder with `SKILL.md` (front-matter `name`, `description`) + optional scripts/templates.
- Discovered from `skills.paths`; only **name + description** go into the system prompt (07 §3).
- The agent loads a skill with the `skill` tool when relevant; the full `SKILL.md` is added to context; scripts run through `bash` (permissions apply).
- Compatible with the common `SKILL.md` layout used by other agents, so existing skill folders work.

## 6. Plugins (P1)
npm packages or local files listed in `plugins`. A plugin exports:
```ts
import { definePlugin, tool } from '@samcode-code/plugin';
import { z } from 'zod';

export default definePlugin({
  name: 'samcode-plugin-laravel',
  version: '1.0.0',
  setup(ctx) {
    ctx.registerTool(tool({
      name: 'artisan', description: 'Run a php artisan command', category: 'execute', readOnly: false,
      input: z.object({ args: z.string() }),
      permissionKey: (i) => ({ tool: 'bash', value: `php artisan ${i.args}` }),   // reuse bash rules
      execute: async (i, t) => ({ output: await t.exec(`php artisan ${i.args}`) }),
    }));
    ctx.registerCommand({ name: 'routes', description: 'List routes', prompt: 'Summarise !`php artisan route:list`' });
    ctx.registerTheme(require('./kano-night.json'));
    ctx.on('turn.completed', (e) => ctx.log.info('done', e.sessionId));
  },
});
```
- Plugin context gives scoped APIs only (register*, on, log, exec through permission engine, config read of its own namespace).
- Plugins run in-process (trusted code the user installed); installing shows a warning; project-listed plugins require folder trust.
- `samcode plugin add|remove|list` (P1). Community registry page on the docs site (P2).

## 7. Extension authoring docs
Docs site sections: "Write an agent", "Write a command", "Hooks cookbook", "Build a plugin", "Use MCP servers", each with copy-paste examples and a test template.
