import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AgentRunner } from '../../src/agent/runner.js';
import { InProcessCoreClient } from '../../src/api/core-api.js';
import type { ModelRef } from '../../src/api/types.js';
import { EventBus } from '../../src/bus/bus.js';
import type { SamCodeEvent } from '../../src/bus/events.js';
import { StubPermissionEngine } from '../../src/permission/engine.js';
import { SessionManager } from '../../src/session/manager.js';
import { tempProject } from '../fixtures.js';
import { hang, MockLanguageModel, type MockScriptEntry, text, toolCall } from '../mock-model.js';

function setup(script: MockScriptEntry[]) {
  const project = tempProject();
  const bus = new EventBus();
  const events: SamCodeEvent[] = [];
  bus.subscribe({}, (e) => events.push(e));
  const model = new MockLanguageModel(script);
  const sessions = new SessionManager({
    dir: project.path('.sessions'),
    cwd: project.dir,
    samcodeVersion: 'test',
    bus,
  });
  const runner = new AgentRunner({
    models: { getModel: async () => model },
    permissions: new StubPermissionEngine('allow'),
    cwd: project.dir,
    bus,
  });
  const client = new InProcessCoreClient({ bus, sessions, runner, defaultModel: 'mock/m' as ModelRef });
  const until = (pred: (e: SamCodeEvent) => boolean) =>
    new Promise<void>((resolve) => {
      if (events.some(pred)) return resolve();
      const off = bus.subscribe({}, (e) => {
        if (pred(e)) {
          off();
          resolve();
        }
      });
    });
  return { project, bus, events, model, sessions, client, until };
}

const prompt = (text: string) => ({ parts: [{ type: 'text' as const, text }] });

describe('S3.3 interrupts', () => {
  it('AC1+AC2: aborts the stream within 200 ms; partial text kept and marked interrupted', async () => {
    const h = setup([hang('partial answer'), text('next ok')]);
    const s = await h.client.createSession({ cwd: h.project.dir });
    await h.client.prompt(s.id, prompt('write an essay'));
    await h.until((e) => e.type === 'message.part.delta' && (e.data as { text: string }).text.endsWith('er'));
    const t0 = performance.now();
    await h.client.interrupt(s.id);
    expect(performance.now() - t0).toBeLessThan(200);
    expect(h.events.find((e) => e.type === 'turn.completed')?.data).toMatchObject({ state: 'interrupted' });

    const detail = await h.client.getSession(s.id);
    const assistant = detail.messages.find((m) => m.role === 'assistant');
    expect(assistant).toMatchObject({ finish: 'interrupted', parts: [{ type: 'text', text: 'partial answer' }] });
    expect(detail.turnState).toBe('idle');
    // persisted: a fresh manager replays the same partial message
    const again = new SessionManager({
      dir: h.project.path('.sessions'),
      cwd: h.project.dir,
      samcodeVersion: 'test',
    }).load(s.id);
    expect(again.messages.find((m) => m.role === 'assistant')).toMatchObject({
      finish: 'interrupted',
      parts: [{ text: 'partial answer' }],
    });

    // AC3: the next prompt works normally and sees the partial answer
    await h.client.prompt(s.id, prompt('continue'));
    const result = await h.client.waitForTurn(s.id);
    expect(result?.state).toBe('done');
    const sent = h.model.calls[1]?.prompt ?? [];
    expect(sent.map((m) => m.role)).toEqual(['system', 'system', 'user', 'assistant', 'user']);
    expect((await h.client.getSession(s.id)).messages.at(-1)?.parts).toEqual([{ type: 'text', text: 'next ok' }]);
  });

  it('AC1: kills the running bash command and its children', async () => {
    const cmd =
      process.platform === 'win32'
        ? `& "${process.execPath}" spawn-child.cjs`
        : `"${process.execPath}" spawn-child.cjs`;
    const h = setup([toolCall('bash', { command: cmd }), text('unused')]);
    h.project.write(
      'spawn-child.cjs',
      [
        'const { spawn } = require("node:child_process");',
        'const { writeFileSync } = require("node:fs");',
        'const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], { stdio: "ignore" });',
        'writeFileSync("child.pid", String(child.pid));',
        'setTimeout(() => {}, 30000);',
        '',
      ].join('\n'),
    );
    const s = await h.client.createSession({ cwd: h.project.dir });
    await h.client.prompt(s.id, prompt('run it'));
    await h.until((e) => e.type === 'tool.started');
    const pidFile = h.project.path('child.pid');
    for (let i = 0; i < 200 && !existsSync(pidFile); i++) await new Promise((r) => setTimeout(r, 20));
    const pid = Number(readFileSync(pidFile, 'utf8'));
    expect(pid).toBeGreaterThan(0);

    const t0 = performance.now();
    await h.client.interrupt(s.id);
    expect(performance.now() - t0).toBeLessThan(process.platform === 'win32' ? 5_000 : 200);
    let alive = true;
    for (let i = 0; i < 50 && alive; i++) {
      try {
        process.kill(pid, 0);
        await new Promise((r) => setTimeout(r, 10));
      } catch {
        alive = false;
      }
    }
    expect(alive).toBe(false);
    const part = (await h.client.getSession(s.id)).messages.flatMap((m) => m.parts).find((p) => p.type === 'tool_call');
    expect(part).toMatchObject({ state: 'cancelled' });
    expect(h.events.find((e) => e.type === 'turn.completed')?.data).toMatchObject({ state: 'interrupted' });
  });

  it('one turn at a time per session', async () => {
    const h = setup([hang()]);
    const s = await h.client.createSession({ cwd: h.project.dir });
    await h.client.prompt(s.id, prompt('one'));
    await expect(h.client.prompt(s.id, prompt('two'))).rejects.toMatchObject({ code: 'TURN_IN_PROGRESS' });
    await h.client.interrupt(s.id);
    expect(await h.client.listSessions()).toHaveLength(1);
  });
});

describe('FR-2.9 message queueing ([S04] S6.4 AC4)', () => {
  const texts = (m: { role: string; parts: { type: string; text?: string }[] }[]) =>
    m.map((x) => `${x.role}:${x.parts.map((p) => p.text ?? p.type).join('+')}`);

  it('a queued message joins the turn at the next step boundary', async () => {
    const h = setup([toolCall('read', { path: 'a.txt' }), text('after queue')]);
    h.project.write('a.txt', 'A');
    const s = await h.client.createSession({ cwd: h.project.dir });
    const first = await h.client.prompt(s.id, prompt('one'));
    const queued = await h.client.prompt(s.id, { ...prompt('also two'), queue: true });
    expect(queued.turnId).toBe(first.turnId);
    await h.until((e) => e.type === 'turn.completed');
    const detail = await h.client.getSession(s.id);
    expect(texts(detail.messages)).toEqual([
      'user:one',
      'assistant:tool_call',
      'user:also two',
      'assistant:after queue',
    ]);
    expect(h.events.filter((e) => e.type === 'turn.completed')).toHaveLength(1);
  });

  it('when the model finishes, queued messages are answered in the same turn', async () => {
    const h = setup([text('first answer'), text('second answer')]);
    const s = await h.client.createSession({ cwd: h.project.dir });
    await h.client.prompt(s.id, prompt('one'));
    await h.client.prompt(s.id, { ...prompt('two'), queue: true });
    await h.until((e) => e.type === 'turn.completed');
    const detail = await h.client.getSession(s.id);
    expect(texts(detail.messages)).toEqual([
      'user:one',
      'assistant:first answer',
      'user:two',
      'assistant:second answer',
    ]);
  });

  it('an interrupted turn drops what is still queued; without queue it is still one turn at a time', async () => {
    const h = setup([hang('…')]);
    const s = await h.client.createSession({ cwd: h.project.dir });
    await h.client.prompt(s.id, prompt('one'));
    await h.client.prompt(s.id, { ...prompt('later'), queue: true });
    await h.client.interrupt(s.id);
    const detail = await h.client.getSession(s.id);
    expect(detail.messages.filter((m) => m.role === 'user')).toHaveLength(1);
    expect(h.sessions.load(s.id).queuedInputs).toEqual([]);
  });
});
