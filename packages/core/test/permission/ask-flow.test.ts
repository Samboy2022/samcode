import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'jsonc-parser';
import { describe, expect, it } from 'vitest';
import { InProcessCoreClient } from '../../src/api/core-api.js';
import type { PermissionAnswer } from '../../src/api/types.js';
import type { SamCodeEvent } from '../../src/bus/events.js';
import { PermissionBroker } from '../../src/permission/broker.js';
import { RulePermissionEngine } from '../../src/permission/engine.js';
import { builtinRules } from '../../src/permission/rules.js';
import { SamCodeError } from '../../src/util/errors.js';
import { harness } from '../agent/harness.js';
import { hang, type MockScriptEntry, step, text, toolCall } from '../mock-model.js';

const posix = process.platform === 'win32' ? describe.skip : describe;

/** Runner + client wired like the TUI will be: rule engine, broker, answers from a callback. */
function setup(
  script: MockScriptEntry[],
  answer: (e: SamCodeEvent & { type: 'permission.asked' }) => PermissionAnswer | undefined,
  files?: Record<string, string>,
) {
  const broker = new PermissionBroker();
  let engine: RulePermissionEngine | undefined;
  const permissions = {
    check: (c: Parameters<RulePermissionEngine['check']>[0]) => (engine as RulePermissionEngine).check(c),
    remember: (...a: Parameters<RulePermissionEngine['remember']>) => (engine as RulePermissionEngine).remember(...a),
  };
  const h = harness(script, {
    permissions,
    askPermission: broker.ask,
    cancelAsk: (id) => broker.cancel(id),
    ...(files ? { files } : {}),
  });
  engine = new RulePermissionEngine({
    projectDir: h.project.dir,
    home: h.project.path('home'),
    layers: [{ name: 'builtin', rules: builtinRules() }],
  });
  const client = new InProcessCoreClient({
    bus: h.bus,
    sessions: h.manager,
    runner: h.runner,
    permissionBroker: broker,
  });
  const asked: (SamCodeEvent & { type: 'permission.asked' })[] = [];
  h.bus.subscribe({ types: ['permission.asked'] }, (e) => {
    const ev = e as SamCodeEvent & { type: 'permission.asked' };
    asked.push(ev);
    const a = answer(ev);
    if (a) queueMicrotask(() => void client.answerPermission(ev.data.requestId, a));
  });
  const run = async (prompt = 'go') => {
    await client.prompt(h.session.id, { parts: [{ type: 'text', text: prompt }] });
    return client.waitForTurn(h.session.id);
  };
  const calls = () => h.session.messages.flatMap((m) => m.parts).filter((p) => p.type === 'tool_call');
  return { h, broker, client, asked, run, calls, engine: () => engine as RulePermissionEngine };
}

posix('S5.2 AC1–2 — the five answers', () => {
  it('once: this call only; the same command asks again', async () => {
    const t = setup(
      [toolCall('bash', { command: 'npm --version' }), toolCall('bash', { command: 'npm --version' }), text('ok')],
      () => ({ answer: 'once' }),
    );
    await t.run();
    expect(t.asked).toHaveLength(2);
    expect(t.calls().map((c) => c.type === 'tool_call' && c.state)).toEqual(['completed', 'completed']);
  });

  it('session: grants the suggested pattern (or the one the user edited) for the rest of the session', async () => {
    const t = setup(
      [
        toolCall('bash', { command: 'node -v' }),
        toolCall('bash', { command: 'node --version' }),
        toolCall('bash', { command: 'npm -v' }),
        text('ok'),
      ],
      (e) => (e.data.subject?.value === 'node -v' ? { answer: 'session', pattern: 'node *' } : { answer: 'deny' }),
    );
    await t.run();
    expect(t.asked.map((e) => e.data.subject?.value)).toEqual(['node -v', 'npm -v']);
    expect(t.asked[0]?.data).toMatchObject({
      tool: 'bash',
      ruleKey: 'bash',
      suggestedPattern: 'node -v*',
      preview: 'node -v',
    });
    expect(t.engine().grants(t.h.session.id)).toEqual([{ tool: 'bash', pattern: 'node *' }]);
    expect(t.calls().map((c) => c.type === 'tool_call' && c.state)).toEqual(['completed', 'completed', 'denied']);
  });

  it('project: writes .samcode/config.local.jsonc, gitignores it, applies at once', async () => {
    const t = setup(
      [toolCall('bash', { command: 'node -v' }), toolCall('bash', { command: 'node -v' }), text('ok')],
      () => ({ answer: 'project' }),
      {
        '.gitignore': 'node_modules\n',
        '.samcode/config.local.jsonc': '// mine\n{\n  "permission": { "bash": "ask" }\n}\n',
      },
    );
    await t.run();
    expect(t.asked).toHaveLength(1);
    const local = t.h.project.read('.samcode/config.local.jsonc');
    expect(local.startsWith('// mine\n')).toBe(true);
    expect(parse(local)).toEqual({ permission: { bash: { '*': 'ask', 'node -v*': 'allow' } } });
    expect(t.h.project.read('.gitignore')).toBe('node_modules\n.samcode/config.local.jsonc\n');
    // Creating the file and .gitignore from nothing.
    const u = setup([toolCall('bash', { command: 'make' }), text('ok')], () => ({ answer: 'project' }), {});
    await u.run();
    expect(u.h.project.read('.samcode/config.local.jsonc')).toBe(
      '// Local SamCode settings for this project (not committed).\n{\n  "permission": {\n    "bash": {\n      "make": "allow"\n    }\n  }\n}\n',
    );
    expect(u.h.project.read('.gitignore')).toBe('.samcode/config.local.jsonc\n');
  });

  it('deny → "Denied by user."; deny with feedback → the text reaches the model', async () => {
    const t = setup(
      [toolCall('bash', { command: 'npm install' }), toolCall('bash', { command: 'yarn' }), text('ok')],
      (e) =>
        e.data.subject?.value === 'npm install'
          ? { answer: 'deny' }
          : { answer: 'deny', feedback: 'Use pnpm instead.' },
    );
    await t.run();
    expect(t.calls().map((c) => c.type === 'tool_call' && c.output)).toEqual([
      'Denied by user.',
      'Denied by user: Use pnpm instead.',
    ]);
    const lastPrompt = JSON.stringify(t.h.mock.calls.at(-1)?.prompt);
    expect(lastPrompt).toContain('Denied by user: Use pnpm instead.');
  });
});

posix('S5.2 AC3 — several asks in one step', () => {
  it('are shown one at a time, in order', async () => {
    const order: string[] = [];
    const t = setup(
      [step(toolCall('read', { path: '/etc/hosts' }), toolCall('read', { path: '/etc/shells' })), text('ok')],
      (e) => {
        order.push(`asked ${(e.data.input as { path: string }).path}`);
        return { answer: 'once' };
      },
    );
    t.h.bus.subscribe({ types: ['permission.answered'] }, () => order.push('answered'));
    await t.run();
    expect(order).toEqual(['asked /etc/hosts', 'answered', 'asked /etc/shells', 'answered']);
  });

  it('an earlier "session" answer covers a queued ask for the same pattern', async () => {
    const t = setup(
      [step(toolCall('read', { path: '/etc/hosts' }), toolCall('read', { path: '/etc/shells' })), text('ok')],
      () => ({ answer: 'session', pattern: '/etc/**' }),
    );
    await t.run();
    expect(t.asked).toHaveLength(1);
    expect(t.calls().map((c) => c.type === 'tool_call' && c.state)).toEqual(['completed', 'completed']);
  });
});

posix('ask details', () => {
  it('edits preview their diff; risky commands carry risk and reason', async () => {
    const t = setup(
      [
        toolCall('read', { path: 'a.txt' }),
        toolCall('edit', { path: 'a.txt', old_string: 'alpha', new_string: 'ALPHA' }),
        toolCall('bash', { command: 'cat .env' }),
        text('ok'),
      ],
      () => ({ answer: 'deny' }),
    );
    writeFileSync(t.h.project.path('.env'), 'X=1');
    await t.run();
    expect(t.asked[0]?.data.preview).toBe('--- a/a.txt\n+++ b/a.txt\n@@ -1,1 +1,1 @@\n-alpha\n+ALPHA');
    expect(t.asked[1]?.data).toMatchObject({
      risk: 'high',
      reason: 'reads the secret file .env',
      suggestedPattern: 'cat .env',
    });
    expect(t.h.project.read('a.txt')).toBe('alpha\n');
  });

  it('an interrupt while asking cancels the call and drops the request', async () => {
    const t = setup([toolCall('bash', { command: 'npm ci' }), hang('never')], () => undefined);
    await t.client.prompt(t.h.session.id, { parts: [{ type: 'text', text: 'go' }] });
    for (let i = 0; i < 50 && t.broker.pending.length === 0; i++) await new Promise((r) => setTimeout(r, 10));
    const requestId = t.broker.pending[0] as string;
    await t.client.interrupt(t.h.session.id);
    expect(t.broker.pending).toEqual([]);
    expect(t.calls().map((c) => c.type === 'tool_call' && c.state)).toEqual(['cancelled']);
    await expect(t.client.answerPermission(requestId, { answer: 'once' })).rejects.toMatchObject({
      code: 'PERMISSION_REQUEST_NOT_FOUND',
    });
    expect(new SamCodeError('PERMISSION_REQUEST_NOT_FOUND', 'x').hint).toMatch(/^Answer the request/);
    expect(existsSync(join(t.h.project.dir, '.samcode'))).toBe(false);
  });
});
