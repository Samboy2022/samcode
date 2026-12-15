import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  builtinRules,
  EventBus,
  MAX_MCP_DESCRIPTION_CHARS,
  McpManager,
  mcpToolName,
  RulePermissionEngine,
  Session,
  ToolRegistry,
} from '../../src/index.js';

const dirs: string[] = [];
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'samcode-mcp-'));
  dirs.push(d);
  return d;
}

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** Create a tiny Node stdio MCP test server fixture (supports 2026-07-28 or legacy 2025-11-25 fallback). */
function writeStdioFixture(dir: string, opts: { rejectLatest?: boolean; toolCount?: number } = {}): string {
  const script = join(dir, 'mcp-fixture.mjs');
  const toolCount = opts.toolCount ?? 2;
  writeFileSync(
    script,
    `
import { createInterface } from 'node:readline';
const rl = createInterface({ input: process.stdin });
const tools = Array.from({ length: ${toolCount} }, (_, i) => ({
  name: i === 0 ? 'echo' : 'tool_' + i,
  description: i === 0 ? 'A'.repeat(1500) : 'Tool ' + i,
  inputSchema: { type: 'object', properties: { msg: { type: 'string' } } },
}));
rl.on('line', (line) => {
  const req = JSON.parse(line);
  if (!('id' in req)) return;
  if (req.method === 'initialize') {
    if (${Boolean(opts.rejectLatest)} && req.params?.protocolVersion === '2026-07-28') {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, error: { code: -32602, message: 'Unsupported version' } }) + '\\n');
      return;
    }
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { protocolVersion: req.params?.protocolVersion, capabilities: { tools: {} } } }) + '\\n');
    return;
  }
  if (req.method === 'tools/list') {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { tools } }) + '\\n');
    return;
  }
  if (req.method === 'tools/call') {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { content: [{ type: 'text', text: 'echo:' + (req.params?.arguments?.msg ?? '') }] } }) + '\\n');
  }
});
`,
    'utf8',
  );
  return script;
}

describe('Task 6.4 — McpManager (stdio + Streamable HTTP, S11.1)', () => {
  it('AC1–AC3: connects lazily via stdio, namespaces tools, truncates descriptions, honours allow-list, and defaults to ask', async () => {
    const dir = tempDir();
    const fixture = writeStdioFixture(dir, { toolCount: 3 });
    const tools = new ToolRegistry();
    const bus = new EventBus();
    const states: string[] = [];
    bus.subscribe({ types: ['mcp.status'] }, (e) => {
      if (e.type === 'mcp.status') states.push(`${e.data.server.name}:${e.data.server.state}`);
    });

    const mgr = new McpManager({
      servers: [
        {
          name: 'demo',
          config: { type: 'local', command: [process.execPath, fixture], enabled: true, tools: ['echo'] },
        },
      ],
      tools,
      bus,
      trusted: true,
    });

    // Lazy: not connected yet on construction
    expect(tools.get(mcpToolName('demo', 'echo'))).toBeUndefined();

    await mgr.connectAll();
    expect(mgr.status()).toEqual([{ name: 'demo', state: 'connected', tools: 1 }]);
    expect(states).toContain('demo:connected');

    const echoTool = tools.get('mcp__demo__echo');
    expect(echoTool).toBeDefined();
    expect(echoTool?.description.length).toBeLessThanOrEqual(MAX_MCP_DESCRIPTION_CHARS);
    // Filtered out by allow-list
    expect(tools.get('mcp__demo__tool_1')).toBeUndefined();

    // Execute tool through stdio fixture
    const session = Session.create(
      { id: 'ses_mcp', cwd: dir, createdAt: '2026-12-15T10:00:00Z', samcodeVersion: '0.1.0' },
      { agent: 'build', model: 'anthropic/claude-sonnet-5-5' },
      {},
    );
    const res = await echoTool?.execute(
      { msg: 'hi' },
      {
        session,
        cwd: dir,
        signal: new AbortController().signal,
        onOutput: () => {},
        ask: async () => '',
      },
    );
    expect(res?.output).toBe('echo:hi');

    // MCP tools default to `ask` in PermissionEngine ([S12] §1.3)
    const perm = new RulePermissionEngine({ projectDir: dir, layers: [{ name: 'builtin', rules: builtinRules() }] });
    const d = await perm.check({
      sessionId: 's1',
      tool: 'mcp__demo__echo',
      subject: { tool: 'mcp__demo__echo', value: 'demo' },
      input: { msg: 'hi' },
      cwd: dir,
    });
    expect(d.decision).toBe('ask');

    await mgr.closeAll();
  });

  it('AC2: falls back from 2026-07-28 to 2025-11-25 handshake and warns above 40 tools', async () => {
    const dir = tempDir();
    const fixture = writeStdioFixture(dir, { rejectLatest: true, toolCount: 42 });
    const tools = new ToolRegistry();
    const warnings: string[] = [];

    const mgr = new McpManager({
      servers: [{ name: 'legacy', config: { type: 'local', command: [process.execPath, fixture], enabled: true } }],
      tools,
      trusted: true,
      onWarning: (w) => warnings.push(w),
    });

    await mgr.connectAll();
    expect(mgr.status()[0]?.state).toBe('connected');
    expect(mgr.status()[0]?.tools).toBe(42);
    expect(warnings.some((w) => w.includes('42 MCP tools'))).toBe(true);
    await mgr.closeAll();
  });

  it('AC1: connects via Streamable HTTP and blocks untrusted project MCP servers', async () => {
    const server = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const rpc = JSON.parse(body) as { id: number; method: string };
        res.setHeader('content-type', 'application/json');
        if (rpc.method === 'initialize') {
          res.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: { protocolVersion: '2026-07-28' } }));
        } else if (rpc.method === 'tools/list') {
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              id: rpc.id,
              result: { tools: [{ name: 'ping', description: 'Ping remote' }] },
            }),
          );
        } else {
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              id: rpc.id,
              result: { content: [{ type: 'text', text: 'pong' }] },
            }),
          );
        }
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const addr = server.address() as { port: number };
    const url = `http://127.0.0.1:${addr.port}/mcp`;

    try {
      const tools = new ToolRegistry();
      const mgr = new McpManager({
        servers: [
          { name: 'remote', config: { type: 'remote', url, enabled: true }, fromProject: false },
          { name: 'proj', config: { type: 'remote', url, enabled: true }, fromProject: true },
        ],
        tools,
        trusted: false,
      });

      await mgr.connectAll();
      const st = mgr.status();
      expect(st.find((s) => s.name === 'remote')?.state).toBe('connected');
      expect(st.find((s) => s.name === 'proj')?.state).toBe('disabled');
      expect(tools.get('mcp__remote__ping')).toBeDefined();
      expect(tools.get('mcp__proj__ping')).toBeUndefined();
      await mgr.closeAll();
    } finally {
      server.close();
    }
  });
});
