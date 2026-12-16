import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AgentRunner, HookRunner, Session, StubPermissionEngine } from '../../src/index.js';
import { MockLanguageModel, text, toolCall } from '../mock-model.js';

const dirs: string[] = [];
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'samcode-hooks-'));
  dirs.push(d);
  return d;
}

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const nodeCmd = (script: string) =>
  process.platform === 'win32' ? `& "${process.execPath}" "${script}"` : `"${process.execPath}" "${script}"`;

describe('Task 6.5 — HookRunner and loop integration (S11.3)', () => {
  it('AC1: passes JSON stdin + env vars, respects match regex, parses {context} on exit 0, warns on non-zero', async () => {
    const dir = tempDir();
    const h1 = join(dir, 'h1.cjs');
    const h2 = join(dir, 'h2.cjs');
    const h3 = join(dir, 'h3.cjs');
    writeFileSync(
      h1,
      'const fs=require("fs");const p=JSON.parse(fs.readFileSync(0,"utf8"));console.log(JSON.stringify({context:p.event+":"+process.env.SAMCODE_SESSION_ID}));\n',
    );
    writeFileSync(h2, 'process.stderr.write("non-fatal oops");process.exit(1);\n');
    writeFileSync(
      h3,
      'console.log(JSON.stringify({context:process.env.SAMCODE_TOOL+":"+process.env.SAMCODE_FILE_PATHS}));\n',
    );
    const runner = new HookRunner({
      trusted: true,
      hooks: {
        user_prompt: [{ command: nodeCmd(h1) }, { command: nodeCmd(h2) }],
        post_tool: [
          {
            match: '^edit$',
            command: nodeCmd(h3),
          },
        ],
      },
    });

    const r1 = await runner.run('user_prompt', { sessionId: 'ses_1', cwd: dir, prompt: 'hi' });
    expect(r1.blocked).toBe(false);
    expect(r1.addedContext).toEqual(['user_prompt:ses_1']);
    expect(r1.warnings.some((w) => w.includes('non-fatal oops'))).toBe(true);

    // Non-matching tool skips hook
    const rSkip = await runner.run('post_tool', { sessionId: 'ses_1', cwd: dir, tool: 'read' });
    expect(rSkip.executed).toBe(0);

    // Matching tool runs hook with SAMCODE_TOOL + SAMCODE_FILE_PATHS
    const rMatch = await runner.run('post_tool', {
      sessionId: 'ses_1',
      cwd: dir,
      tool: 'edit',
      filePaths: ['src/app.ts'],
    });
    expect(rMatch.executed).toBe(1);
    expect(rMatch.addedContext).toEqual(['edit:src/app.ts']);
  });

  it('AC2: exit 2 on pre_tool blocks the tool and sends stderr to the model', async () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'a.txt'), 'hello\n');
    const blockScript = join(dir, 'block.cjs');
    writeFileSync(blockScript, 'process.stderr.write("migrations are frozen");process.exit(2);\n');
    const hooks = new HookRunner({
      trusted: true,
      hooks: {
        pre_tool: [
          {
            match: '^write$',
            command: nodeCmd(blockScript),
          },
        ],
      },
    });

    const mock = new MockLanguageModel([
      toolCall('write', { path: 'mig.sql', content: 'DROP TABLE x;' }),
      text('Blocked by hook.'),
    ]);
    const session = Session.create(
      { id: 'ses_hook', cwd: dir, createdAt: '2026-12-15T10:00:00Z', samcodeVersion: '0.1.0' },
      { agent: 'build', model: 'anthropic/claude-sonnet-5-5' },
      {},
    );
    const runner = new AgentRunner({
      models: { getModel: async () => mock },
      permissions: new StubPermissionEngine('allow'),
      cwd: dir,
      hooks,
    });

    await runner.runTurn(session, { parts: [{ type: 'text', text: 'write mig.sql' }] }, new AbortController().signal);
    const call = session.messages.flatMap((m) => m.parts).find((p) => p.type === 'tool_call');
    expect(call?.type === 'tool_call' && call.state).toBe('denied');
    expect(call?.type === 'tool_call' && call.output).toContain('migrations are frozen');
  });

  it('AC3: project hooks never run in untrusted folders', async () => {
    const dir = tempDir();
    const hooks = new HookRunner({
      trusted: false,
      hooks: {
        pre_tool: [
          {
            fromProject: true,
            command: `"${process.execPath}" -e 'process.exit(2)'`,
          },
        ],
      },
    });

    const res = await hooks.run('pre_tool', { sessionId: 'ses_1', cwd: dir, tool: 'bash' });
    expect(res.executed).toBe(0);
    expect(res.blocked).toBe(false);
  });
});
