# 14 — Headless Mode, Server API, SDK & Integrations

Code: `packages/core/src/server/`, `packages/sdk/`, `packages/cli/src/commands/run.ts`, `integrations/github-action/`.

---

## 1. `samcode run` (headless)
```bash
samcode run "Fix the failing tests" -m deepseek/deepseek-chat --max-steps 40 --max-cost 0.50 \
  --allow "bash(npm test*)" --allow "edit" --stream-json > run.jsonl
```
- Output modes: default = final assistant text only; `--json` = one JSON object at the end `{ sessionId, result, usage, cost, filesChanged, exitReason }`; `--stream-json` = every `SamCodeEvent` as JSONL (05 §6).
- Permissions: no dialogs. Asks resolve to `--permission-default` (default `deny`). `--allow`/`--deny` flags add session rules (`tool(pattern)` syntax).
- Exit codes: `0` done · `1` error · `2` permission denied blocked progress or `ask_user` needed · `3` budget/step limit · `130` interrupted.
- Stdin: if piped, appended to the prompt as a fenced block.
- `--continue` / `--session <id>` to continue a previous headless or interactive session.

## 2. Server (`samcode serve`)
Hono app; OpenAPI 3.1 spec generated from Zod (`/openapi.json`); docs at `/docs` (Scalar) when `--dev`.

| Method & path | Purpose |
|---|---|
| `GET /health` | `{ ok, version }` |
| `GET /events?sessionId=` | SSE stream of `SamCodeEvent` |
| `POST /sessions` · `GET /sessions` · `GET /sessions/:id` · `DELETE /sessions/:id` | session CRUD |
| `POST /sessions/:id/prompt` | start a turn `{ parts, agent?, model? }` → `202 { turnId }` |
| `POST /sessions/:id/interrupt` | stop |
| `POST /permissions/:requestId` | `{ answer: 'once'|'session'|'project'|'deny', pattern?, feedback? }` |
| `POST /questions/:requestId` | answer ask_user |
| `POST /sessions/:id/undo` · `POST /sessions/:id/rewind` · `POST /sessions/:id/compact` | |
| `PUT /sessions/:id/model` · `PUT /sessions/:id/agent` | |
| `GET /sessions/:id/export?format=md|json` | |
| `GET /providers` · `GET /models` · `GET /agents` · `GET /commands` · `GET /mcp` | catalogue |
| `GET /config` · `PATCH /config?scope=` | config |
| `GET /files?query=` | fuzzy file search for mention pickers |

Security: binds `127.0.0.1` by default; bearer token required on every request (generated per start, stored 0600); CORS off unless `--cors <origin>`; remote binding requires `--allow-remote` and prints a warning. Rate limit 20 req/s per token.

## 3. TypeScript SDK (`@samcode/sdk`)
```ts
import { createSamCodeClient } from '@samcode/sdk';
const samcode = await createSamCodeClient({ url: 'http://127.0.0.1:4096', token });   // or { spawn: true } starts a local server
const s = await samcode.sessions.create({ cwd: process.cwd(), agent: 'build' });
const stop = samcode.events.subscribe({ sessionId: s.id }, (e) => {
  if (e.type === 'permission.asked') samcode.permissions.answer(e.data.requestId, { answer: 'once' });
  if (e.type === 'message.part.delta') process.stdout.write(e.data.text ?? '');
});
await samcode.sessions.prompt(s.id, { parts: [{ type: 'text', text: 'Add a health check route' }] });
await samcode.turns.waitForIdle(s.id);
stop();
```
Generated types from the OpenAPI spec + hand-written helpers (`waitForIdle`, `runToCompletion`).

## 4. GitHub Action (`samcode-code/action`)
```yaml
- uses: samcode-code/action@v1
  with:
    model: anthropic/claude-sonnet-5-5
    anthropic_api_key: ${{ secrets.ANTHROPIC_API_KEY }}
    mode: review            # review | fix | custom
    prompt: ""              # for custom
```
- `review`: runs the `review` agent on the PR diff, posts one summary comment + inline comments (max 20) via the GitHub API.
- `fix` on `issue_comment` containing `/samcode fix`: creates a branch, runs build agent headless with `--max-cost`, pushes, opens a PR. Uses the workflow's `GITHUB_TOKEN` with least privileges documented.
- Never runs on PRs from forks with secrets (documented guard; `pull_request_target` discouraged).

## 5. Docker image
`ghcr.io/samcode-code/samcode:<version>` (Alpine musl binary + git + ripgrep + bash). Use: `docker run -it -v $PWD:/work -e ANTHROPIC_API_KEY ghcr.io/samcode-code/samcode`. Also the sandbox backend (08 §5).

## 6. Editors (designed-for)
- **ACP (Agent Client Protocol)** adapter (P2): `samcode acp` speaks ACP over stdio so ACP-capable editors (e.g. Zed) can host SamCode as an agent.
- **VS Code extension** (post-1.0): webview client using the SDK + `samcode serve` spawned per workspace; diff viewer uses VS Code's native diff editor.
