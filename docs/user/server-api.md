# Server API (`samcode serve`)

SamCode exposes its engine over HTTP and Server-Sent Events (SSE) so editors, scripts, and the TypeScript SDK (`@samcode/sdk`) can drive sessions programmatically.

## Starting the server

```bash
samcode serve --port 4096
```

### Flags

| Flag | Default | Description |
|---|---|---|
| `--port <port>` | `4096` | TCP port to listen on (`0` picks an ephemeral port) |
| `--host <host>` | `127.0.0.1` | Host interface to bind |
| `--allow-remote` | `false` | Required when binding to a non-local host; prints a security warning |
| `--token <token>` | random 256-bit hex | Bearer token (can also be supplied via `SAMCODE_SERVER_TOKEN`) |
| `--cors <origin>` | off | Allow cross-origin requests from a single origin |
| `--dev` | `false` | Serve interactive Scalar API docs at `/docs` |
| `-m, --model <ref>` | config default | Default model for new sessions |

On startup, the server writes its URL, port, PID, and bearer token to `~/.local/state/samcode/server.json` with `0600` permissions and removes it on clean shutdown.

## Security model

- **Bearer token required** on every endpoint (`Authorization: Bearer <token>`). Missing or invalid tokens return `401`.
- **DNS-rebinding protection**: when bound locally, requests with non-loopback `Host` headers are rejected with `403`.
- **CORS is disabled** unless `--cors <origin>` is explicitly passed.
- **Rate limit**: 20 requests/second per token (`429` with `Retry-After: 1`).
- **Localhost only by default**: non-local `--host` values are refused unless `--allow-remote` is passed.

## Endpoints

| Method & path | Purpose |
|---|---|
| `GET /health` | `{ ok: true, version }` |
| `GET /openapi.json` | OpenAPI 3.1.0 specification generated from Zod schemas |
| `GET /docs` | Scalar API reference (only with `--dev`) |
| `GET /events?sessionId=&types=` | SSE stream (`event: <type>`, `data: <SamCodeEvent JSON>`) |
| `POST /sessions` | Create a session → `201 SessionInfo` |
| `GET /sessions?cwd=&limit=` | List sessions → `200 SessionInfo[]` |
| `GET /sessions/:id` | Session detail + messages → `200 SessionDetail` |
| `DELETE /sessions/:id` | Delete a session → `204` |
| `POST /sessions/:id/prompt` | Start a turn `{ parts, agent?, model? }` → `202 TurnHandle` |
| `POST /sessions/:id/interrupt` | Abort an active turn → `204` |
| `POST /permissions/:requestId` | Answer a `permission.asked` event → `204` |
| `POST /questions/:requestId` | Answer a `question.asked` event → `204` |
| `POST /sessions/:id/undo` | Undo file changes from the last turn → `204` |
| `POST /sessions/:id/rewind` | Rewind files and/or conversation → `204` |
| `POST /sessions/:id/compact` | Compact session history → `200 { action }` |
| `PUT /sessions/:id/model` | Switch session model → `204` |
| `PUT /sessions/:id/agent` | Switch session agent → `204` |
| `GET /sessions/:id/export?format=md\|json` | Export session with secrets redacted |
| `GET /providers` · `GET /models` · `GET /agents` · `GET /commands` · `GET /mcp` | Catalogue & MCP status |
| `GET /config` · `PATCH /config?scope=user\|project\|local` | Read/update configuration |
| `GET /files?query=&limit=` | Fuzzy project file search |
