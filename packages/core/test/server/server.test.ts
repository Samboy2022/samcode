import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AgentRegistry,
  AgentRunner,
  ConfigService,
  createServerApp,
  EventBus,
  InProcessCoreClient,
  ModelCatalog,
  PermissionBroker,
  ProviderRegistry,
  QuestionBroker,
  readServerState,
  SessionManager,
  StubPermissionEngine,
  startServer,
  ToolRegistry,
} from '../../src/index.js';
import { MockLanguageModel } from '../../src/provider/mock/mock-model.js';

const temps: string[] = [];
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'samcode-server-test-'));
  temps.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of temps.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function createTestCore(projectDir: string, mockModel?: MockLanguageModel) {
  const bus = new EventBus();
  const model = mockModel ?? new MockLanguageModel([{ kind: 'text', text: 'Hello from server!' }]);
  const dataDir = join(projectDir, '.data');
  const registry = new ProviderRegistry();
  const modelResolver = { getModel: async () => model };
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
    models: modelResolver,
    tools: new ToolRegistry([]),
    permissions: new StubPermissionEngine('allow'),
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
    commands: [{ name: 'hello', description: 'Say hi', template: 'Hello', source: 'project', filePath: 'hello.md' }],
  });
  return { client, bus, sessions, dataDir, permissionBroker, questionBroker };
}

function rawHttpGet(
  port: number,
  path: string,
  headers: Record<string, string>,
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, path, method: 'GET', headers }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

describe('Local HTTP + SSE server (Task 7.1 / S12.1)', () => {
  it('enforces Bearer token auth (401), Host-header DNS-rebinding protection (403), CORS off, and rate limit (429)', async () => {
    const dir = makeTempDir();
    const { client } = createTestCore(dir);
    let now = 1_000_000;
    const token = 'test-secret-token-12345';
    const app = createServerApp({
      api: client,
      token,
      version: '0.1.0',
      projectDir: dir,
      rateLimitPerSecond: 3,
      now: () => now,
    });

    // Missing token → 401
    const noAuth = await app.request('/health');
    expect(noAuth.status).toBe(401);

    // Wrong token → 401
    const badAuth = await app.request('/health', { headers: { Authorization: 'Bearer wrong' } });
    expect(badAuth.status).toBe(401);

    // Bad Host header (DNS rebinding) → 403
    const badHost = await app.request('http://evil.com/health', {
      headers: { Host: 'evil.com', Authorization: `Bearer ${token}` },
    });
    expect(badHost.status).toBe(403);

    const trickyHost = await app.request('http://127.0.0.1.evil.com/health', {
      headers: { Host: '127.0.0.1.evil.com:4096', Authorization: `Bearer ${token}` },
    });
    expect(trickyHost.status).toBe(403);

    // CORS off by default
    const ok1 = await app.request('/health', {
      headers: { Authorization: `Bearer ${token}`, Origin: 'https://example.com' },
    });
    expect(ok1.status).toBe(200);
    expect(ok1.headers.get('access-control-allow-origin')).toBeNull();
    expect(await ok1.json()).toEqual({ ok: true, version: '0.1.0' });

    // Rate limit: 3 allowed in 1s, 4th → 429
    expect((await app.request('/health', { headers: { Authorization: `Bearer ${token}` } })).status).toBe(200);
    expect((await app.request('/health', { headers: { Authorization: `Bearer ${token}` } })).status).toBe(200);
    const limited = await app.request('/health', { headers: { Authorization: `Bearer ${token}` } });
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('1');

    // Window advances → allowed again
    now += 1_001;
    expect((await app.request('/health', { headers: { Authorization: `Bearer ${token}` } })).status).toBe(200);
  });

  it('supports CORS only when corsOrigin is configured and /docs only when dev is true', async () => {
    const dir = makeTempDir();
    const { client } = createTestCore(dir);
    const token = 'tok';

    const prodApp = createServerApp({ api: client, token, version: '0.1.0', projectDir: dir });
    expect((await prodApp.request('/docs', { headers: { Authorization: `Bearer ${token}` } })).status).toBe(404);

    const devApp = createServerApp({
      api: client,
      token,
      version: '0.1.0',
      projectDir: dir,
      corsOrigin: 'http://localhost:3000',
      dev: true,
    });
    const preflight = await devApp.request('/health', {
      method: 'OPTIONS',
      headers: { Origin: 'http://localhost:3000' },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe('http://localhost:3000');

    const docs = await devApp.request('/docs', { headers: { Authorization: `Bearer ${token}` } });
    expect(docs.status).toBe(200);
    expect(await docs.text()).toContain('@scalar/api-reference');
  });

  it('serves OpenAPI 3.1.0 spec from Zod schemas with all [S14] §2 paths', async () => {
    const dir = makeTempDir();
    const { client } = createTestCore(dir);
    const token = 'tok';
    const app = createServerApp({ api: client, token, version: '1.2.3', projectDir: dir });

    const res = await app.request('/openapi.json', { headers: { Authorization: `Bearer ${token}` } });
    expect(res.status).toBe(200);
    const spec = (await res.json()) as {
      openapi: string;
      info: { version: string };
      paths: Record<string, unknown>;
      components: { schemas: Record<string, unknown> };
    };
    expect(spec.openapi).toBe('3.1.0');
    expect(spec.info.version).toBe('1.2.3');
    for (const p of [
      '/health',
      '/events',
      '/sessions',
      '/sessions/{id}',
      '/sessions/{id}/prompt',
      '/sessions/{id}/interrupt',
      '/permissions/{requestId}',
      '/questions/{requestId}',
      '/sessions/{id}/undo',
      '/sessions/{id}/rewind',
      '/sessions/{id}/compact',
      '/sessions/{id}/model',
      '/sessions/{id}/agent',
      '/sessions/{id}/export',
      '/providers',
      '/models',
      '/agents',
      '/commands',
      '/mcp',
      '/config',
      '/files',
    ]) {
      expect(spec.paths).toHaveProperty(p);
    }
    expect(spec.components.schemas).toHaveProperty('SessionInfo');
    expect(spec.components.schemas).toHaveProperty('UserInput');
    expect(spec.components.schemas).toHaveProperty('PermissionAnswer');
  });

  it('handles sessions CRUD, catalogue, config, files search, export, and agent/model switching', async () => {
    const dir = makeTempDir();
    mkdirSync(join(dir, 'src'), { recursive: true });
    writeFileSync(join(dir, 'src', 'health.ts'), 'export const ok = true;\n');
    writeFileSync(join(dir, 'README.md'), '# Test\n');
    const { client } = createTestCore(dir);
    const token = 'tok';
    const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const app = createServerApp({ api: client, token, version: '0.1.0', projectDir: dir, rateLimitPerSecond: 100 });

    // Create session
    const createdRes = await app.request('/sessions', {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ agent: 'build', title: 'Server Test' }),
    });
    expect(createdRes.status).toBe(201);
    const created = (await createdRes.json()) as { id: string; title: string; agent: string };
    expect(created.title).toBe('Server Test');

    // List & get session
    const listRes = await app.request('/sessions', { headers: auth });
    expect(((await listRes.json()) as { id: string }[]).some((s) => s.id === created.id)).toBe(true);

    const getRes = await app.request(`/sessions/${created.id}`, { headers: auth });
    expect(getRes.status).toBe(200);

    // Switch agent & model
    const putAgent = await app.request(`/sessions/${created.id}/agent`, {
      method: 'PUT',
      headers: auth,
      body: JSON.stringify({ agent: 'plan' }),
    });
    expect(putAgent.status).toBe(204);

    const putModel = await app.request(`/sessions/${created.id}/model`, {
      method: 'PUT',
      headers: auth,
      body: JSON.stringify({ model: 'mock/test-model' }),
    });
    expect(putModel.status).toBe(204);

    // Export md & json
    const exportMd = await app.request(`/sessions/${created.id}/export?format=md`, { headers: auth });
    expect(exportMd.status).toBe(200);
    expect(exportMd.headers.get('content-type')).toContain('text/markdown');

    const exportJson = await app.request(`/sessions/${created.id}/export?format=json`, { headers: auth });
    expect(exportJson.status).toBe(200);
    expect(exportJson.headers.get('content-type')).toContain('application/json');

    // Catalogue endpoints
    expect((await app.request('/providers', { headers: auth })).status).toBe(200);
    expect((await app.request('/models', { headers: auth })).status).toBe(200);
    const agents = (await (await app.request('/agents', { headers: auth })).json()) as { name: string }[];
    expect(agents.some((a) => a.name === 'build')).toBe(true);
    const commands = (await (await app.request('/commands', { headers: auth })).json()) as { name: string }[];
    expect(commands.some((c) => c.name === 'hello')).toBe(true);
    expect((await app.request('/mcp', { headers: auth })).status).toBe(200);

    // Config GET + PATCH
    expect((await app.request('/config', { headers: auth })).status).toBe(200);
    const patchRes = await app.request('/config?scope=project', {
      method: 'PATCH',
      headers: auth,
      body: JSON.stringify({ maxSteps: 25 }),
    });
    expect(patchRes.status).toBe(204);

    // Files fuzzy search
    const filesRes = await app.request('/files?query=health', { headers: auth });
    expect(filesRes.status).toBe(200);
    expect((await filesRes.json()) as { files: string[] }).toEqual({ files: ['src/health.ts'] });

    // Delete session
    const delRes = await app.request(`/sessions/${created.id}`, { method: 'DELETE', headers: auth });
    expect(delRes.status).toBe(204);
    expect((await app.request(`/sessions/${created.id}`, { headers: auth })).status).toBe(404);
  });

  it('starts real TCP server, writes 0600 server.json, rejects remote bind without --allow-remote, rejects bad Host over TCP, and streams SSE events', async () => {
    const dir = makeTempDir();
    const { client, dataDir } = createTestCore(dir);
    const stateDir = join(dataDir, 'state');

    // Remote bind refused without allowRemote
    await expect(
      startServer({ api: client, version: '0.1.0', projectDir: dir, host: '0.0.0.0', port: 0 }),
    ).rejects.toThrow(/--allow-remote/);

    const srv = await startServer({
      api: client,
      version: '0.1.0',
      projectDir: dir,
      port: 0,
      stateDir,
      rateLimitPerSecond: 100,
    });
    try {
      // state/server.json exists with mode 0600 on POSIX
      expect(srv.statePath).toBeDefined();
      const saved = readServerState(stateDir);
      expect(saved?.token).toBe(srv.token);
      expect(saved?.port).toBe(srv.port);
      if (process.platform !== 'win32' && srv.statePath) {
        expect(statSync(srv.statePath).mode & 0o777).toBe(0o600);
      }

      // Raw TCP DNS-rebinding attack: bad Host header → 403
      const attack = await rawHttpGet(srv.port, '/health', {
        Host: 'attacker.example:4096',
        Authorization: `Bearer ${srv.token}`,
      });
      expect(attack.status).toBe(403);

      // Create session and subscribe to SSE /events?sessionId=...
      const headers = { Authorization: `Bearer ${srv.token}`, 'Content-Type': 'application/json' };
      const s = (await (
        await fetch(`${srv.url}/sessions`, { method: 'POST', headers, body: JSON.stringify({}) })
      ).json()) as { id: string };

      const sseAbort = new AbortController();
      const sseRes = await fetch(`${srv.url}/events?sessionId=${encodeURIComponent(s.id)}`, {
        headers: { Authorization: `Bearer ${srv.token}` },
        signal: sseAbort.signal,
      });
      expect(sseRes.status).toBe(200);
      expect(sseRes.headers.get('content-type')).toContain('text/event-stream');

      // Start a turn → 202
      const promptRes = await fetch(`${srv.url}/sessions/${s.id}/prompt`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ parts: [{ type: 'text', text: 'Say hello' }] }),
      });
      expect(promptRes.status).toBe(202);

      // Read SSE until turn.completed
      const reader = sseRes.body?.getReader();
      if (!reader) throw new Error('Expected SSE response body');
      const decoder = new TextDecoder();
      let buf = '';
      const eventTypes: string[] = [];
      let deltaText = '';
      while (!eventTypes.includes('turn.completed') && !eventTypes.includes('turn.failed')) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let sep = buf.indexOf('\n\n');
        while (sep !== -1) {
          const block = buf.slice(0, sep);
          buf = buf.slice(sep + 2);
          const dataLine = block.split('\n').find((l) => l.startsWith('data: '));
          if (dataLine) {
            const ev = JSON.parse(dataLine.slice(6)) as { type: string; data: { text?: string } };
            eventTypes.push(ev.type);
            if (ev.type === 'message.part.delta') deltaText += ev.data.text ?? '';
          }
          sep = buf.indexOf('\n\n');
        }
      }
      sseAbort.abort();
      expect(eventTypes).toContain('message.part.delta');
      expect(eventTypes).toContain('turn.completed');
      expect(deltaText).toContain('Hello from server!');
    } finally {
      await srv.close();
    }
    // server.json cleaned up on close
    expect(readServerState(stateDir)).toBeUndefined();
  });
});
