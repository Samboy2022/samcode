/**
 * Phase 5 exit test (M4) in a real terminal: @mentions, /compact, /undo, rewind and resume work
 * together ([S04] S8.3, S8.4, S9.1, S9.2). The model is a mock script, so this checks what the user
 * sees and what happens to files and sessions; what reaches the model is covered by
 * core/test/context/phase5-review-fixes.test.ts and the context tests.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { type PtySession, sleep, startSamcode } from './pty.js';

const running: PtySession[] = [];
afterEach(() => {
  for (const s of running.splice(0)) s.kill();
});

function sandbox() {
  const root = mkdtempSync(join(tmpdir(), 'samcode-p5-'));
  const project = join(root, 'project');
  const config = join(root, 'config');
  for (const d of [project, config, join(root, 'home')]) mkdirSync(d);
  writeFileSync(join(project, 'notes.txt'), 'SECRET-NOTES-CONTENT\n');
  writeFileSync(join(config, 'config.jsonc'), JSON.stringify({ theme: 'samcode-dark', permission: { edit: 'allow' } }));
  const env = (script: unknown[]) => {
    const file = join(root, `script-${Math.random().toString(36).slice(2)}.json`);
    writeFileSync(file, JSON.stringify(script));
    return {
      SAMCODE_CONFIG_DIR: config,
      SAMCODE_DATA_DIR: join(root, 'data'),
      HOME: join(root, 'home'),
      SAMCODE_TEST_MODEL: `mock:${file}`,
    };
  };
  return { root, project, env };
}

async function send(s: PtySession, text: string) {
  s.type(text);
  await sleep(250);
  s.type('\r');
}

function sessionFiles(root: string): string[] {
  const projects = join(root, 'data', 'projects');
  if (!existsSync(projects)) return [];
  return readdirSync(projects).flatMap((p) => {
    const dir = join(projects, p, 'sessions');
    return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.jsonl')) : [];
  });
}

describe('Phase 5 exit test (PTY)', () => {
  it('@mention, /compact, /undo, rewind, then resume with -c', async () => {
    const box = sandbox();
    const b = join(box.project, 'b.txt');
    const s = startSamcode({
      cwd: box.project,
      env: box.env([
        'That file holds notes.', // turn 1
        'Notes chat', // auto-title, right after turn 1
        { tool: 'write', input: { path: 'b.txt', content: 'v1\n' } }, // turn 2
        'Created b.',
        { tool: 'read', input: { path: 'b.txt' } }, // turn 3
        { tool: 'write', input: { path: 'b.txt', content: 'v2\n' } },
        'Changed b.',
        'Summary: created b.txt, then changed it.', // /compact
      ]),
      args: ['-m', 'mock/m'],
    });
    running.push(s);
    await s.waitFor('Do you trust the files in');
    s.type('\r');
    await s.waitFor('Ask anything');

    // @mention: the file goes to the model, not into the user's bubble.
    await send(s, 'what is in @notes.txt please');
    await s.waitFor('That file holds notes.');
    expect(s.screen()).toContain('what is in @notes.txt please');
    expect(s.screen()).not.toContain('SECRET-NOTES-CONTENT');

    await send(s, 'create b');
    await s.waitFor('Created b.');
    await send(s, 'change b');
    await s.waitFor('Changed b.');
    expect(readFileSync(b, 'utf8')).toBe('v2\n');

    await send(s, '/compact');
    await s.waitFor('Compacted conversation');

    // /undo reverts the last turn's file change.
    await send(s, '/undo');
    await s.waitFor("Undid the last turn's file changes.");
    expect(readFileSync(b, 'utf8')).toBe('v1\n');

    // Esc Esc → Rewind: newest message first; go to "create b", files + conversation.
    s.type('\x1b');
    await sleep(150);
    s.type('\x1b');
    await s.waitFor('Rewind session');
    await s.waitFor('Choose a user message');
    s.type('\x1b[B'); // down to "create b"
    await sleep(150);
    s.type('\r');
    await sleep(300);
    s.type('1');
    await sleep(800);
    expect(existsSync(b)).toBe(false); // created in that turn: removed again
    // The prompt is back in the input for editing (once: the history ends before it).
    const input = s
      .screen()
      .split('\n')
      .filter((l) => l.includes('›'));
    expect(input.at(-1)).toContain('create b');
    s.type('\x15'); // clear the input
    s.kill();
    await s.exited();

    // Resume the same session with a first prompt: it goes to that session, not a new one.
    expect(sessionFiles(box.root)).toHaveLength(1);
    const r = startSamcode({
      cwd: box.project,
      env: box.env(['Continuing where we left off.']),
      args: ['-m', 'mock/m', '-c', 'continue please'],
    });
    running.push(r);
    await r.waitFor('Resumed session');
    await r.waitFor('Continuing where we left off.');
    expect(sessionFiles(box.root)).toHaveLength(1);
  }, 120_000);
});
