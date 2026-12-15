import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AgentRunner,
  CheckpointStore,
  InProcessCoreClient,
  REWIND_LIMITATIONS,
  SessionManager,
  StubPermissionEngine,
} from '../../src/index.js';
import { MockLanguageModel, text, toolCall } from '../mock-model.js';

const dirs: string[] = [];
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'samcode-rewind-'));
  dirs.push(d);
  return d;
}

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('Task 5.8 — Undo and rewind (S9.2)', () => {
  it('AC1: CoreAPI.undo restores edited files, deletes created files, and adds a system note', async () => {
    const projectDir = tempDir();
    const dataDir = tempDir();
    writeFileSync(join(projectDir, 'a.txt'), 'original\n');

    const sessions = new SessionManager({ dir: join(dataDir, 'sessions'), cwd: projectDir, samcodeVersion: '0.1.0' });
    const checkpoints = new CheckpointStore({
      projectDir,
      dir: join(dataDir, 'checkpoints'),
      git: false, // copy mode works identically without spawning git
    });
    const mock = new MockLanguageModel([
      toolCall('read', { path: 'a.txt' }),
      toolCall('edit', { path: 'a.txt', old_string: 'original', new_string: 'modified' }),
      toolCall('write', { path: 'created.txt', content: 'brand new\n' }),
      text('Updated a.txt and created created.txt.'),
    ]);
    const runner = new AgentRunner({
      models: { getModel: async () => mock },
      permissions: new StubPermissionEngine('allow'),
      cwd: projectDir,
      checkpoints,
    });
    const client = new InProcessCoreClient({
      sessions,
      runner,
      checkpoints,
      defaultModel: 'anthropic/claude-sonnet-5-5',
    });

    const created = await client.createSession({ cwd: projectDir });
    await client.prompt(created.id, { parts: [{ type: 'text', text: 'Modify a.txt and create created.txt' }] });
    await client.waitForTurn(created.id);

    expect(readFileSync(join(projectDir, 'a.txt'), 'utf8')).toBe('modified\n');
    expect(existsSync(join(projectDir, 'created.txt'))).toBe(true);

    await client.undo(created.id);
    expect(readFileSync(join(projectDir, 'a.txt'), 'utf8')).toBe('original\n');
    expect(existsSync(join(projectDir, 'created.txt'))).toBe(false);

    const detail = await client.getSession(created.id);
    expect(
      detail.messages.some(
        (m) => m.role === 'system_note' && m.parts.some((p) => p.type === 'text' && p.text.includes('undid')),
      ),
    ).toBe(true);
    sessions.close();
  });

  it('AC2–AC3: CoreAPI.rewind supports files+conversation, conversation only, and files only; limitations text defined', async () => {
    expect(REWIND_LIMITATIONS).toContain('external programs');
    expect(REWIND_LIMITATIONS).toContain('databases');

    const projectDir = tempDir();
    const dataDir = tempDir();
    writeFileSync(join(projectDir, 'file.txt'), 'v0\n');

    const sessions = new SessionManager({ dir: join(dataDir, 'sessions'), cwd: projectDir, samcodeVersion: '0.1.0' });
    const checkpoints = new CheckpointStore({ projectDir, dir: join(dataDir, 'checkpoints'), git: false });
    const mock = new MockLanguageModel([
      // Turn 1: edit v0 -> v1
      toolCall('read', { path: 'file.txt' }),
      toolCall('edit', { path: 'file.txt', old_string: 'v0', new_string: 'v1' }),
      text('Now v1.'),
      // Turn 2: edit v1 -> v2
      toolCall('edit', { path: 'file.txt', old_string: 'v1', new_string: 'v2' }),
      text('Now v2.'),
    ]);
    const runner = new AgentRunner({
      models: { getModel: async () => mock },
      permissions: new StubPermissionEngine('allow'),
      cwd: projectDir,
      checkpoints,
    });
    const client = new InProcessCoreClient({
      sessions,
      runner,
      checkpoints,
      defaultModel: 'anthropic/claude-sonnet-5-5',
    });

    const created = await client.createSession({ cwd: projectDir });
    await client.prompt(created.id, { parts: [{ type: 'text', text: 'Turn 1' }] });
    await client.waitForTurn(created.id);
    await client.prompt(created.id, { parts: [{ type: 'text', text: 'Turn 2' }] });
    await client.waitForTurn(created.id);

    expect(readFileSync(join(projectDir, 'file.txt'), 'utf8')).toBe('v2\n');
    const before = await client.getSession(created.id);
    const userMsgs = before.messages.filter((m) => m.role === 'user');
    expect(userMsgs).toHaveLength(2);
    const turn2UserId = userMsgs[1]?.id ?? '';

    // 1. Files only to turn 2 → file reverts to v1, conversation stays intact + system note added
    await client.rewind(created.id, turn2UserId, { files: true, conversation: false });
    expect(readFileSync(join(projectDir, 'file.txt'), 'utf8')).toBe('v1\n');
    const afterFilesOnly = await client.getSession(created.id);
    expect(afterFilesOnly.messages.filter((m) => m.role === 'user')).toHaveLength(2);
    expect(afterFilesOnly.messages.some((m) => m.role === 'system_note')).toBe(true);

    // 2. Conversation only to turn 1 → conversation truncated, file stays v1
    const turn1UserId = userMsgs[0]?.id ?? '';
    await client.rewind(created.id, turn1UserId, { files: false, conversation: true });
    expect(readFileSync(join(projectDir, 'file.txt'), 'utf8')).toBe('v1\n');
    const afterConvOnly = await client.getSession(created.id);
    // Ends just before turn 1's prompt: the TUI puts that prompt back in the input to edit and resend.
    expect(afterConvOnly.messages.map((m) => m.id)).toEqual([]);

    // Original records remain in JSONL with a `rewind` record
    const rawRecords = sessions.readRecords(created.id);
    expect(rawRecords.some((r) => r.kind === 'rewind' && r.toMessageId === turn1UserId)).toBe(true);
    sessions.close();
  });
});
