---
"@samcode-code/core": patch
"@samcode-code/tui": patch
"@samcode-code/cli": patch
---

MCP client (Task 6.4 / S11.1): `McpManager` with stdio and Streamable HTTP transports (plus read-only legacy SSE deprecation warning), MCP `2026-07-28` requests with automatic `2025-11-25` handshake fallback, lazy connect after startup, `disabled|connecting|connected|needs_auth|failed` states with 3× retry and `mcp.status` events, `mcp__<server>__<tool>` namespacing, 1,024-char description cap, per-server `tools` allow-list, > 40 tools warning, untrusted project server blocking, `CoreAPI.mcpStatus`, `samcode mcp add|list|remove`, `/mcp`, and `docs/user/mcp-servers.md`.
