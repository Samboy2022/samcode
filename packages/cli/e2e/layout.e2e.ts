/**
 * Phase 4 exit gate: the TUI works at 80×24 and adapts at 120 and 140 columns ([S03] §6, [S04] S6.3,
 * S6.6). One mock turn writes a todo list and edits a file; the screen is read through a PTY.
 * 80: everything fits, todo list under the conversation, unified diff. 120: todo list docked on the
 * right. 140: side-by-side diff.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { type PtySession, startSamcode } from './pty.js';

const running: PtySession[] = [];
afterEach(() => {
  for (const s of running.splice(0)) s.kill();
});

const ORIGINAL = ['export function greet(name: string) {', "  return 'Hello ' + name;", '}', ''].join('\n');

function sandbox() {
  const root = mkdtempSync(join(tmpdir(), 'samcode-layout-'));
  const project = join(root, 'project');
  const config = join(root, 'config');
  mkdirSync(project);
  mkdirSync(config);
  mkdirSync(join(root, 'home'));
  writeFileSync(join(project, 'app.ts'), ORIGINAL);
  // Not a first run, and edits allowed, so the turn runs without dialogs.
  writeFileSync(join(config, 'config.jsonc'), JSON.stringify({ theme: 'samcode-dark', permission: { edit: 'allow' } }));
  const script = join(root, 'script.json');
  writeFileSync(
    script,
    JSON.stringify([
      {
        tool: 'todo_write',
        input: {
          todos: [
            { id: '1', content: 'Read app.ts', status: 'completed' },
            { id: '2', content: 'Use a template string', status: 'in_progress' },
            { id: '3', content: 'Run the tests', status: 'pending' },
          ],
        },
      },
      { tool: 'read', input: { path: 'app.ts' } },
      {
        tool: 'edit',
        input: { path: 'app.ts', old_string: "  return 'Hello ' + name;", new_string: '  return `Hello ${name}`;' },
      },
      'Switched greet() to a template string.',
    ]),
  );
  const env = {
    SAMCODE_CONFIG_DIR: config,
    SAMCODE_DATA_DIR: join(root, 'data'),
    HOME: join(root, 'home'),
    SAMCODE_TEST_MODEL: `mock:${script}`,
  };
  return { project, env };
}

async function runTurn(cols: number, rows: number): Promise<string[]> {
  const box = sandbox();
  const s = startSamcode({ cwd: box.project, env: box.env, args: ['-m', 'mock/m'], cols, rows });
  running.push(s);
  await s.waitFor('Yes, trust this folder');
  await new Promise((r) => setTimeout(r, 150));
  s.type('\r');
  await s.waitFor('Ask anything');
  s.type('make greet use a template string');
  await new Promise((r) => setTimeout(r, 200));
  s.type('\r');
  await s.waitFor('Switched greet() to a template string.');
  await new Promise((r) => setTimeout(r, 300));
  if (process.env.LAYOUT_DEBUG) process.stderr.write(`\n=== ${cols}x${rows}\n${s.screen()}\n`);
  return s.screen().split('\n');
}

/** The input box and status bar fit: box corners on one row, nothing cut. */
function expectFits(lines: string[], cols: number) {
  const top = lines.findLastIndex((l) => l.trimStart().startsWith('╭'));
  expect(top).toBeGreaterThanOrEqual(0);
  const row = lines[top] ?? '';
  expect(row.trimEnd().endsWith('╮')).toBe(true);
  expect(row.trimEnd().length).toBeLessThanOrEqual(cols);
  expect(lines.some((l) => l.trimStart().startsWith('build ·'))).toBe(true);
}

describe('layout at 80×24, 120 and 140 columns (PTY)', () => {
  it('80×24: fits; todo list below; unified diff', async () => {
    const lines = await runTurn(80, 24);
    expectFits(lines, 80);
    const text = lines.join('\n');
    expect(text).toContain('Use a template string');
    // Unified: the removed and the added line are on separate rows.
    const del = lines.find((l) => l.includes("'Hello ' + name"));
    expect(del).toBeDefined();
    expect(del).not.toContain('`Hello ${name}`');
  });

  it('120×30: the todo list docks on the right', async () => {
    const lines = await runTurn(120, 30);
    expectFits(lines, 120);
    const todo = lines.find((l) => l.includes('Use a template string'));
    expect(todo).toBeDefined();
    expect((todo ?? '').indexOf('Use a template string')).toBeGreaterThan(70);
  });

  it('140×40: side-by-side diff', async () => {
    const lines = await runTurn(140, 40);
    expectFits(lines, 140);
    // Split: old and new versions of the line share a row.
    expect(lines.some((l) => l.includes("'Hello ' + name") && l.includes('`Hello ${name}`'))).toBe(true);
  });
});
