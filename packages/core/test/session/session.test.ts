import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Message } from '../../src/api/types.js';
import { EventBus } from '../../src/bus/bus.js';
import { SessionManager } from '../../src/session/manager.js';
import { SessionRecordSchema } from '../../src/session/records.js';
import { SamCodeError } from '../../src/util/errors.js';
import { tempProject } from '../fixtures.js';

let clock = Date.parse('2026-12-14T10:00:00Z');
const now = () => {
  clock += 1000;
  return new Date(clock);
};

function manager(dir: string, extra: { bus?: EventBus; onWarning?: (m: string) => void } = {}) {
  return new SessionManager({ dir, cwd: '/work/app', samcodeVersion: '0.0.0-test', now, ...extra });
}

/** A typical turn: user message, assistant streaming text + one tool call, usage. */
function playTurn(m: SessionManager) {
  const s = m.create({ agent: 'build', model: 'anthropic/claude-sonnet-5-5' });
  const user: Message = {
    id: 'msg_user1',
    sessionId: s.id,
    role: 'user',
    createdAt: now().toISOString(),
    agent: 'build',
    parts: [{ type: 'text', text: 'Add a hello function' }],
  };
  s.addMessage(user);
  const asst: Message = {
    id: 'msg_asst1',
    sessionId: s.id,
    role: 'assistant',
    createdAt: now().toISOString(),
    agent: 'build',
    model: s.model,
    parts: [],
  };
  s.addMessage(asst);
  // streaming: not persisted
  s.setPart('msg_asst1', 0, { type: 'text', text: 'Sure' }, { persist: false });
  s.setPart('msg_asst1', 0, { type: 'text', text: 'Sure, adding it.' }, { persist: true });
  s.setPart(
    'msg_asst1',
    1,
    { type: 'tool_call', callId: 'call_1', tool: 'write', input: { path: 'a.ts' }, state: 'running' },
    { persist: false },
  );
  s.setPart(
    'msg_asst1',
    1,
    { type: 'tool_call', callId: 'call_1', tool: 'write', input: { path: 'a.ts' }, state: 'completed', output: 'ok' },
    { persist: true },
  );
  s.recordUsage(
    'msg_asst1',
    { input: 1200, output: 80, cacheRead: 1000, cacheWrite: 0, reasoning: 0, costUsd: 0.004 },
    'stop',
  );
  s.setMeta({ title: 'Hello function' });
  s.sync();
  return s;
}

describe('Session + SessionManager ([S13] §1)', () => {
  it('AC1: write → replay → deep-equal state', () => {
    const p = tempProject();
    const live = playTurn(manager(p.dir));
    const replayed = manager(p.dir).load(live.id);
    expect(replayed).not.toBe(live);
    expect(replayed.detail()).toEqual(live.detail());
    expect(replayed.detail()).toMatchObject({
      title: 'Hello function',
      agent: 'build',
      model: 'anthropic/claude-sonnet-5-5',
      cost: { input: 1200, output: 80, cacheRead: 1000, costUsd: 0.004 },
      status: 'idle',
      turnState: 'idle',
    });
    expect(replayed.message('msg_asst1')?.finish).toBe('stop');
  });

  it('only completed parts are written; every line is a valid v1 record', () => {
    const p = tempProject();
    const s = playTurn(manager(p.dir));
    const lines = readFileSync(join(p.dir, `${s.id}.jsonl`), 'utf8')
      .trim()
      .split('\n');
    const records = lines.map((l) => SessionRecordSchema.parse(JSON.parse(l)));
    expect(records.map((r) => r.kind)).toEqual([
      'header',
      'meta',
      'message',
      'message',
      'part.update',
      'part.update',
      'usage',
      'meta',
    ]);
    const text = lines.join('\n');
    expect(text).not.toContain('"Sure"');
    expect(text).not.toContain('"running"');
    expect(records[0]).toMatchObject({
      v: 1,
      kind: 'header',
      id: s.id,
      cwd: '/work/app',
      samcodeVersion: '0.0.0-test',
    });
  });

  it('AC2: truncated last line ignored with a warning', () => {
    const p = tempProject();
    const s = playTurn(manager(p.dir));
    const file = join(p.dir, `${s.id}.jsonl`);
    writeFileSync(file, `${readFileSync(file, 'utf8')}{"v":1,"kind":"meta","title":"Cut`);
    const warn = vi.fn();
    const loaded = manager(p.dir, { onWarning: warn }).load(s.id);
    expect(loaded.title).toBe('Hello function');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('ignored an incomplete last line'));
  });

  it('AC3: delete index.json → rebuilt from the session files', () => {
    const p = tempProject();
    const m = manager(p.dir);
    const a = playTurn(m);
    const b = m.create({ agent: 'plan', model: 'openai/gpt-5' });
    m.close();
    const before = JSON.parse(readFileSync(m.indexFile, 'utf8'));
    expect(Object.keys(before.sessions).sort()).toEqual([a.id, b.id].sort());
    rmSync(m.indexFile);
    const fresh = manager(p.dir);
    expect(fresh.list().map((s) => s.id)).toEqual([b.id, a.id]); // newest first
    expect(JSON.parse(readFileSync(fresh.indexFile, 'utf8'))).toEqual(before);
    writeFileSync(fresh.indexFile, 'not json');
    expect(manager(p.dir).list()).toHaveLength(2);
  });

  it('rewind drops later messages on replay; unknown ids → SESSION_NOT_FOUND', () => {
    const p = tempProject();
    const m = manager(p.dir);
    const s = playTurn(m);
    m.close();
    writeFileSync(
      join(p.dir, `${s.id}.jsonl`),
      `${readFileSync(join(p.dir, `${s.id}.jsonl`), 'utf8')}{"v":1,"kind":"rewind","toMessageId":"msg_user1"}\n`,
    );
    expect(
      manager(p.dir)
        .load(s.id)
        .messages.map((x) => x.id),
    ).toEqual(['msg_user1']);
    const err = (() => {
      try {
        manager(p.dir).load('ses_01JZZZZZZZZZZZZZZZZZZZZZZZ');
      } catch (e) {
        return e;
      }
    })();
    expect(err).toBeInstanceOf(SamCodeError);
    expect((err as SamCodeError).code).toBe('SESSION_NOT_FOUND');
  });

  it('emits session.created, message.created and session.updated on the bus', () => {
    const p = tempProject();
    const bus = new EventBus();
    const types: string[] = [];
    bus.subscribe({}, (e) => types.push(e.type));
    const s = manager(p.dir, { bus }).create({ agent: 'build', model: 'a/b' });
    s.addMessage({
      id: 'msg_x',
      sessionId: s.id,
      role: 'user',
      createdAt: now().toISOString(),
      agent: 'build',
      parts: [],
    });
    s.turn.transition('streaming');
    s.setTodos([]);
    expect(types).toEqual(['session.created', 'message.created', 'session.updated', 'todo.updated']);
    expect(s.info().status).toBe('active');
  });
});
