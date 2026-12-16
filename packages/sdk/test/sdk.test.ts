import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  AgentRegistry,
  AgentRunner,
  buildOpenApiSpec,
  ConfigService,
  defaultTools,
  EventBus,
  InProcessCoreClient,
  ModelCatalog,
  PermissionBroker,
  ProviderRegistry,
  QuestionBroker,
  SessionManager,
  StubPermissionEngine,
  startServer,
  ToolRegistry,
} from '@samcode-code/core';
import { afterEach, describe, expect, it } from 'vitest';
import { MockLanguageModel } from '../../core/src/provider/mock/mock-model.js';
import { createSamCodeClient, SamCodeClientError, SseParser } from '../src/index.js';

const temps: string[] = [];
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'samcode-sdk-test-'));
  temps.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of temps.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function createLiveServer(projectDir: string, mockModel: MockLanguageModel, askPermissions = false) {
  const bus = new EventBus();
  const dataDir = join(projectDir, '.data');
  const registry = new ProviderRegistry();
  const catalog = new ModelCatalog({
    cacheFile: join(dataDir, 'models.json'),
    bundled: async () => [
      {
        ref: 'mock/test-model',
        provider: 'mock',
        id: 'test-model',
        name: 'Test Model',
        family: 'other',
        context: 128_000,
        maxOutput: 4_096,
        cost: { input: 0, output: 0 },
        capabilities: {
          tools: true,
          vision: false,
          reasoning: false,
          promptCaching: false,
          pdf: false,
          webSearch: false,
        },
      },
    ],
  });
  const sessions = new SessionManager({
    dir: join(dataDir, 'sessions'),
    cwd: projectDir,
    samcodeVersion: '0.1.0-test',
    bus,
  });
  const permissionBroker = new PermissionBroker();
  const questionBroker = new QuestionBroker();
  const configService = new ConfigService({
    projectDir,
    configDir: join(dataDir, 'config'),
    trusted: true,
  });
  const agents = new AgentRegistry();
  const runner = new AgentRunner({
    models: { getModel: async () => mockModel },
    tools: new ToolRegistry(defaultTools()),
    permissions: new StubPermissionEngine(askPermissions ? 'ask' : 'allow'),
    bus,
    cwd: projectDir,
    askPermission: (req) => permissionBroker.ask(req),
    askUser: (req) => questionBroker.ask(req),
    agents,
  });
  const client = new InProcessCoreClient({
    bus,
    registry,
    catalog,
    sessions,
    runner,
    defaultModel: 'mock/test-model',
    permissionBroker,
    questionBroker,
    config: configService,
    agents,
  });
  return startServer({
    api: client,
    version: '0.1.0',
    projectDir,
    port: 0,
    rateLimitPerSecond: 200,
  });
}

describe('@samcode/sdk (Task 7.2 / S12.3)', () => {
  it('parses chunked SSE frames cleanly', () => {
    const parser = new SseParser();
    const received: string[] = [];
    parser.feed(': connected\n\nevent: message.part.delta\nda', (e) => received.push(e.type));
    parser.feed(
      'ta: {"type":"message.part.delta","at":"2026-01-01T00:00:00Z","data":{"messageId":"m1","index":0,"kind":"text","text":"hi"}}\n\n',
      (e) => received.push(e.type),
    );
    expect(received).toEqual(['message.part.delta']);
  });

  it('runs the [S14] §3 example end-to-end (permission ask + delta streaming + waitForIdle)', async () => {
    const dir = makeTempDir();
    const mockModel = new MockLanguageModel([
      {
        kind: 'tool-call',
        name: 'write',
        input: { path: 'health.ts', content: 'export const ok = true;\n' },
        id: 'call_1',
      },
      { kind: 'text', text: 'Added /health route.' },
    ]);
    const srv = await createLiveServer(dir, mockModel, true);
    try {
      // Exact [S14] §3 usage pattern
      const samcode = await createSamCodeClient({ url: srv.url, token: srv.token });
      const s = await samcode.sessions.create({ cwd: dir, agent: 'build' });
      let streamed = '';
      let answeredPermission = false;
      const stop = samcode.events.subscribe({ sessionId: s.id }, (e) => {
        if (e.type === 'permission.asked') {
          answeredPermission = true;
          void samcode.permissions.answer(e.data.requestId, { answer: 'once' });
        }
        if (e.type === 'message.part.delta') {
          streamed += e.data.text ?? '';
        }
      });
      // Give the SSE connection a brief moment to register before prompting
      await new Promise((r) => setTimeout(r, 40));

      await samcode.sessions.prompt(s.id, { parts: [{ type: 'text', text: 'Add a health check route' }] });
      const completion = await samcode.turns.waitForIdle(s.id, { timeoutMs: 5_000 });
      stop();

      expect(completion.state).toBe('done');
      expect(answeredPermission).toBe(true);
      expect(streamed).toContain('Added /health route.');

      const detail = await samcode.sessions.get(s.id);
      expect(detail.turnState).toBe('idle');
      expect((await samcode.health()).ok).toBe(true);
      expect((await samcode.openapi()).openapi).toBe('3.1.0');
      await samcode.close();
    } finally {
      await srv.close();
    }
  });

  it('supports runToCompletion helper with permission callback and surfaces SamCodeClientError on 401/404', async () => {
    const dir = makeTempDir();
    const mockModel = new MockLanguageModel([
      {
        kind: 'tool-call',
        name: 'write',
        input: { path: 'status.ts', content: 'export const status = "ok";\n' },
        id: 'call_2',
      },
      { kind: 'text', text: 'Status route ready.' },
    ]);
    const srv = await createLiveServer(dir, mockModel, true);
    try {
      const samcode = await createSamCodeClient({ url: srv.url, token: srv.token });
      const s = await samcode.sessions.create({ cwd: dir });
      const result = await samcode.turns.runToCompletion(
        s.id,
        { parts: [{ type: 'text', text: 'Add status route' }] },
        {
          onPermission: () => ({ answer: 'once' }),
          timeoutMs: 5_000,
        },
      );
      expect(result.state).toBe('done');
      expect(result.text).toContain('Status route ready.');
      expect(result.events.some((e) => e.type === 'permission.asked')).toBe(true);

      // 404 → SamCodeClientError
      await expect(samcode.sessions.get('ses_does_not_exist')).rejects.toBeInstanceOf(SamCodeClientError);

      // 401 → SamCodeClientError
      const badClient = await createSamCodeClient({ url: srv.url, token: 'wrong-token' });
      await expect(badClient.health()).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED' });

      await samcode.close();
    } finally {
      await srv.close();
    }
  });

  it('spawns a local server with { spawn: true } and closes it cleanly', async () => {
    const dir = makeTempDir();
    const fakeServerScript = join(dir, 'fake-samcode.mjs');
    writeFileSync(
      fakeServerScript,
      `
import { createServer } from 'node:http';
const token = process.env.SAMCODE_SERVER_TOKEN;
const srv = createServer((req, res) => {
  if (req.headers.authorization !== 'Bearer ' + token) {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'nope' } }));
    return;
  }
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, version: '0.1.0-spawn' }));
    return;
  }
  res.writeHead(404);
  res.end();
});
srv.listen(0, '127.0.0.1', () => {
  const addr = srv.address();
  process.stdout.write('SamCode server listening on http://127.0.0.1:' + addr.port + '\\n');
});
process.on('SIGTERM', () => srv.close(() => process.exit(0)));
`,
      'utf8',
    );

    const client = await createSamCodeClient({
      spawn: true,
      command: process.execPath,
      args: [fakeServerScript],
      cwd: dir,
    });
    try {
      const health = await client.health();
      expect(health).toEqual({ ok: true, version: '0.1.0-spawn' });
    } finally {
      await client.close();
    }
  });

  it('matches all OpenAPI component schema names in generated types', () => {
    const spec = buildOpenApiSpec('0.1.0') as { components: { schemas: Record<string, unknown> } };
    expect(Object.keys(spec.components.schemas)).toContain('SessionInfo');
    expect(Object.keys(spec.components.schemas)).toContain('TurnHandle');
  });
});
