# Use MCP Servers

SamCode supports the **Model Context Protocol (MCP)** over **stdio** (local processes) and **Streamable HTTP** (remote servers), sending MCP `2026-07-28` requests with automatic fallback to the `2025-11-25` handshake.

## Adding Servers

```bash
# Local stdio server
samcode mcp add postgres -- npx -y @modelcontextprotocol/server-postgres "$DATABASE_URL"

# Remote Streamable HTTP server
samcode mcp add github --url https://api.githubcopilot.com/mcp/

# List and remove
samcode mcp list
samcode mcp remove github
```

Or configure `mcp` directly in `~/.config/samcode/config.jsonc` or `.samcode/config.jsonc`:
```jsonc
{
  "mcp": {
    "filesystem-docs": {
      "type": "local",
      "command": ["npx", "-y", "@modelcontextprotocol/server-filesystem", "./docs"],
      "enabled": true,
      "tools": ["read_file", "list_directory"]
    }
  }
}
```

## Security & Tool Rules
- Servers connect **lazily** after the TUI is interactive (zero startup overhead).
- Tools are namespaced `mcp__<server>__<tool>` and default to `ask` in `PermissionEngine`.
- Tool descriptions are capped at 1,024 characters, and SamCode warns if more than 40 MCP tools are active (use `"tools": [...]` per server to allow-list).
- Project-defined MCP servers **never auto-start in untrusted folders**.
- Inspect server status anytime with `/mcp`.
