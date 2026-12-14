import { describe, expect, it } from 'vitest';
import { QuestionBroker } from '../../src/agent/question-broker.js';
import { InProcessCoreClient } from '../../src/api/core-api.js';
import type { SamCodeEvent } from '../../src/bus/events.js';
import { PermissionBroker } from '../../src/permission/broker.js';
import { RulePermissionEngine } from '../../src/permission/engine.js';
import { builtinRules } from '../../src/permission/rules.js';
import { NO_USER_ANSWER } from '../../src/tool/ask_user/index.js';
import { harness } from '../agent/harness.js';
import { hang, step, text, toolCall } from '../mock-model.js';

const outputs = (h: ReturnType<typeof harness>) =>
  h.session.messages.flatMap((m) => m.parts).flatMap((p) => (p.type === 'tool_call' ? [p.output] : []));

describe('S4.6 AC1 — todo_write / todo_read', () => {
  it('replaces the list, emits todo.updated, and todo_read shows it', async () => {
    const todos = [
      { id: '1', content: 'Read the parser', status: 'completed' },
      { id: '2', content: 'Fix the bug', status: 'in_progress' },
      { id: '3', content: 'Add a test', status: 'pending' },
    ] as const;
    const h = harness([
      toolCall('todo_write', { todos }),
      toolCall('todo_read', {}),
      toolCall('todo_write', { todos: [] }),
      text('ok'),
    ]);
    await h.run('go');
    const updates = h.events.filter((e) => e.type === 'todo.updated').map((e) => e.data);
    expect(updates).toEqual([{ todos }, { todos: [] }]);
    expect(outputs(h)).toEqual([
      'Todo list updated:\n[x] Read the parser (1)\n[~] Fix the bug (2)\n[ ] Add a test (3)',
      '[x] Read the parser (1)\n[~] Fix the bug (2)\n[ ] Add a test (3)',
      'Todo list updated:\nThe todo list is empty.',
    ]);
    expect(h.session.todos).toEqual([]);
  });

  it('rejects duplicate ids without changing the list; "one in_progress" is left to the prompt', async () => {
    const h = harness([
      toolCall('todo_write', {
        todos: [
          { id: 'a', content: 'x', status: 'pending' },
          { id: 'a', content: 'y', status: 'pending' },
        ],
      }),
      toolCall('todo_write', {
        todos: [
          { id: 'a', content: 'x', status: 'in_progress' },
          { id: 'b', content: 'y', status: 'in_progress' },
        ],
      }),
      text('ok'),
    ]);
    await h.run('go');
    expect(outputs(h)[0]).toBe('Todo ids must be unique; "a" appears twice.');
    expect(h.session.todos.map((t) => t.status)).toEqual(['in_progress', 'in_progress']);
  });
});

/** Runner + client with brokers, as the TUI will have them, through the real permission engine. */
function wired(script: Parameters<typeof harness>[0], answer: (e: SamCodeEvent) => unknown) {
  const questions = new QuestionBroker();
  const permissions = new PermissionBroker();
  let engine: RulePermissionEngine | undefined;
  const h = harness(script, {
    permissions: { check: (c) => (engine as RulePermissionEngine).check(c) },
    askUser: questions.ask,
    cancelQuestion: (id) => questions.cancel(id),
    askPermission: permissions.ask,
  });
  engine = new RulePermissionEngine({
    projectDir: h.project.dir,
    home: '/home/me',
    layers: [{ name: 'builtin', rules: builtinRules() }],
  });
  const client = new InProcessCoreClient({
    bus: h.bus,
    sessions: h.manager,
    runner: h.runner,
    questionBroker: questions,
    permissionBroker: permissions,
  });
  const order: string[] = [];
  h.bus.subscribe({ types: ['question.asked', 'permission.asked'] }, (e) => {
    order.push(e.type);
    const a = answer(e);
    if (a === undefined) return;
    const id = (e.data as { requestId: string }).requestId;
    queueMicrotask(
      () =>
        void (e.type === 'question.asked'
          ? client.answerQuestion(id, a as string | string[])
          : client.answerPermission(id, a as never)),
    );
  });
  const run = async () => {
    await client.prompt(h.session.id, { parts: [{ type: 'text', text: 'go' }] });
    return client.waitForTurn(h.session.id);
  };
  return { h, client, questions, order, run };
}

describe('S4.6 AC2 — ask_user', () => {
  it('emits question.asked and returns the answer to the model (single and multiple)', async () => {
    const t = wired(
      [
        toolCall('ask_user', { question: 'Which database?', options: ['Postgres', 'SQLite'] }),
        toolCall('ask_user', { question: 'Which targets?', options: ['mac', 'linux', 'windows'], multi: true }),
        toolCall('ask_user', { question: 'Anything else?' }),
        text('ok'),
      ],
      (e) => {
        const q = (e.data as { question: string }).question;
        return q === 'Which database?' ? 'SQLite' : q === 'Which targets?' ? ['mac', 'linux'] : '';
      },
    );
    await t.run();
    const asked = t.h.events.filter((e) => e.type === 'question.asked').map((e) => e.data);
    expect(asked[0]).toEqual({
      requestId: expect.stringMatching(/^req_/),
      question: 'Which database?',
      options: ['Postgres', 'SQLite'],
    });
    expect(asked[1]).toMatchObject({ multiple: true });
    expect(outputs(t.h)).toEqual([
      'The user answered: SQLite',
      'The user chose: mac, linux',
      'The user gave no answer.',
    ]);
  });

  it('headless (no answerer): "no user available", no event', async () => {
    const h = harness([toolCall('ask_user', { question: 'Proceed?' }), text('ok')]);
    await h.run('go');
    expect(outputs(h)).toEqual([NO_USER_ANSWER]);
    expect(h.events.some((e) => e.type === 'question.asked')).toBe(false);
  });

  it('questions and permission asks of one step are shown one at a time', async () => {
    const t = wired(
      [step(toolCall('bash', { command: 'npm ci' }), toolCall('ask_user', { question: 'Q?' })), text('ok')],
      (e) => (e.type === 'question.asked' ? 'A' : { answer: 'deny' }),
    );
    t.h.bus.subscribe({ types: ['permission.answered'] }, () => t.order.push('answered'));
    await t.run();
    expect(t.order).toEqual(['permission.asked', 'answered', 'question.asked']);
  });

  it('an interrupt while asking cancels the call and drops the question', async () => {
    const t = wired([toolCall('ask_user', { question: 'Wait?' }), hang('never')], () => undefined);
    await t.client.prompt(t.h.session.id, { parts: [{ type: 'text', text: 'go' }] });
    for (let i = 0; i < 50 && t.questions.pending.length === 0; i++) await new Promise((r) => setTimeout(r, 10));
    const id = t.questions.pending[0] as string;
    expect(id).toMatch(/^req_/);
    await t.client.interrupt(t.h.session.id);
    expect(t.questions.pending).toEqual([]);
    expect(t.h.session.messages.flatMap((m) => m.parts).find((p) => p.type === 'tool_call')).toMatchObject({
      state: 'cancelled',
    });
    await expect(t.client.answerQuestion(id, 'late')).rejects.toMatchObject({ code: 'REQUEST_NOT_FOUND' });
  });
});
