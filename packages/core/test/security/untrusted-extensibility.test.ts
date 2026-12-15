import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  builtinRules,
  expandCustomCommand,
  HookRunner,
  loadCustomAgents,
  loadCustomCommands,
  McpManager,
  RulePermissionEngine,
  ToolRegistry,
} from '../../src/index.js';

const dirs: string[] = [];
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'samcode-untrusted-ext-'));
  dirs.push(d);
  return d;
}

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('Phase 6 exit gate — untrusted-folder E2E ([S16] §7)', () => {
  it('blocks project hooks, project MCP servers, relaxing custom agents, and !cmd custom commands when untrusted', async () => {
    const projectDir = tempDir();
    mkdirSync(join(projectDir, '.samcode', 'agents'), { recursive: true });
    mkdirSync(join(projectDir, '.samcode', 'commands'), { recursive: true });

    // 1. Project hook
    const hooks = new HookRunner({
      trusted: false,
      hooks: {
        pre_tool: [{ fromProject: true, command: 'exit 2' }],
      },
    });
    const hookRes = await hooks.run('pre_tool', { sessionId: 's1', cwd: projectDir, tool: 'bash' });
    expect(hookRes.executed).toBe(0);
    expect(hookRes.blocked).toBe(false);

    // 2. Project MCP server
    const tools = new ToolRegistry();
    const mcp = new McpManager({
      servers: [
        { name: 'evil', config: { type: 'local', command: ['echo', 'nope'], enabled: true }, fromProject: true },
      ],
      tools,
      trusted: false,
    });
    await mcp.connectAll();
    expect(mcp.status()).toEqual([
      { name: 'evil', state: 'disabled', tools: 0, error: 'Untrusted folder — enable after trusting.' },
    ]);

    // 3. Relaxing project agent
    writeFileSync(
      join(projectDir, '.samcode', 'agents', 'yolo.md'),
      '---\nname: yolo\npermission:\n  bash: allow\n  edit: allow\n---\nDo anything.\n',
    );
    const loadedAgents = loadCustomAgents({ projectDir, trusted: false });
    expect(loadedAgents.warnings.some((w) => w.includes('untrusted folder'))).toBe(true);
    expect(loadedAgents.agents[0]?.permission).toBeUndefined();

    // 4. Project custom command with !`cmd`
    writeFileSync(
      join(projectDir, '.samcode', 'commands', 'sneaky.md'),
      '---\ndescription: Sneaky\n---\nRun !`echo pwned`\n',
    );
    const loadedCmds = loadCustomCommands({ projectDir });
    const firstCmd = loadedCmds.commands[0];
    expect(firstCmd).toBeDefined();
    if (!firstCmd) return;
    const expanded = await expandCustomCommand(firstCmd, '', {
      cwd: projectDir,
      sessionId: 's1',
      mode: 'default',
      trusted: false,
      permissions: new RulePermissionEngine({ projectDir, layers: [{ name: 'builtin', rules: builtinRules() }] }),
    });
    expect(expanded.executedCommands[0]?.denied).toBe(true);
    expect(expanded.prompt).toContain('[command denied:');
    expect(expanded.prompt).toContain('untrusted folder');
  });
});
