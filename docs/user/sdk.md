# TypeScript SDK (`@samcode/sdk`)

`@samcode/sdk` is a zero-dependency TypeScript HTTP + SSE client for the SamCode local server (`samcode serve`). Its request and response types are generated from the server's OpenAPI 3.1.0 specification.

## Quick start

```ts
import { createSamCodeClient } from '@samcode/sdk';

// Connect to a running server, or pass { spawn: true } to start one automatically:
const samcode = await createSamCodeClient({ url: 'http://127.0.0.1:4096', token });
const s = await samcode.sessions.create({ cwd: process.cwd(), agent: 'build' });

const stop = samcode.events.subscribe({ sessionId: s.id }, (e) => {
  if (e.type === 'permission.asked') {
    void samcode.permissions.answer(e.data.requestId, { answer: 'once' });
  }
  if (e.type === 'message.part.delta') {
    process.stdout.write(e.data.text ?? '');
  }
});

await samcode.sessions.prompt(s.id, {
  parts: [{ type: 'text', text: 'Add a health check route' }],
});
await samcode.turns.waitForIdle(s.id);
stop();
await samcode.close();
```

## Spawning a local server automatically

```ts
const samcode = await createSamCodeClient({
  spawn: true,
  cwd: process.cwd(),
  model: 'anthropic/claude-sonnet-5-5',
});
```

`spawn: true` launches `samcode serve --host 127.0.0.1 --port 0`, passes a freshly generated random bearer token via `SAMCODE_SERVER_TOKEN`, waits for the listening URL, and terminates the child server cleanly when `await samcode.close()` is called.

## High-level helper: `turns.runToCompletion`

`runToCompletion` subscribes to SSE before starting the turn, streams deltas, invokes optional `onPermission` / `onQuestion` callbacks, and resolves with `{ turnId, state, text, usage, events }`:

```ts
const result = await samcode.turns.runToCompletion(
  s.id,
  { parts: [{ type: 'text', text: 'Run the unit tests' }] },
  {
    onPermission: () => ({ answer: 'once' }),
    timeoutMs: 60_000,
  },
);
console.log(result.text);
```

## Regenerating OpenAPI types

```bash
bun scripts/gen-sdk-types.ts
```
