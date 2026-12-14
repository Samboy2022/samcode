/**
 * [S04] S6.6 acceptance: AC1 status bar with responsive truncation, AC2 todo panel dock + Ctrl+T,
 * AC3 notifications; plus S5.3 AC3 mode badges.
 */
import type { CostTotals, Message } from '@samcode-code/core';
import { render, renderToString } from 'ink';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/app.js';
import { formatTokens, meter, modeBadge, StatusBar } from '../../src/components/StatusBar.js';
import { TodoPanel } from '../../src/components/TodoPanel.js';
import { createNotifier, osNotifyCommand } from '../../src/notify.js';
import { initialState, lastRequestTokens, reducer } from '../../src/state/reducer.js';
import { ev, FakeClient, FakeStdin, FakeStdout, message, plain, Themed, tick } from '../helpers.js';

const COST: CostTotals = {
  input: 18_200,
  output: 2_100,
  cacheRead: 9_000,
  cacheWrite: 0,
  reasoning: 0,
  costUsd: 0.084,
};
const MODEL = 'anthropic/claude-sonnet-5-5';

const bar = (width: number, extra: Partial<Parameters<typeof StatusBar>[0]> = {}) =>
  plain(
    renderToString(
      <Themed>
        <StatusBar
          agent="build"
          model={MODEL}
          cost={COST}
          width={width}
          context={{ used: 40_000, window: 128_000 }}
          {...extra}
        />
      </Themed>,
      { columns: width },
    ),
  );

describe('S6.6 AC1: status bar per [S03] §6, responsive per [S11] §2', () => {
  it('wide: agent · model, context meter, tokens, estimated cost, hints', () => {
    const out = bar(140);
    expect(out).toContain(' build · anthropic/claude-sonnet-5-5');
    expect(out).toContain('▰▰▱▱▱▱▱▱ 31%');
    expect(out).toContain('↑18k ↓2.1k');
    expect(out).toContain('$0.08 est.');
    expect(out).toContain('⏎ send');
  });

  it('< 100 columns drops the tokens; < 80 shortens the model', () => {
    expect(bar(99)).not.toContain('↑');
    expect(bar(99)).toContain('anthropic/claude-sonnet-5-5');
    const narrow = bar(79);
    expect(narrow).toContain('build · claude-sonnet-5-5');
    expect(narrow).not.toContain('anthropic/');
  });

  it('ui.showCost / ui.showTokens false hide them', () => {
    const out = bar(140, { showCost: false, showTokens: false });
    expect(out).not.toContain('est.');
    expect(out).not.toContain('↑');
  });

  it('meter and number helpers', () => {
    expect(meter(0.61, 5, false)).toBe('▰▰▰▱▱');
    expect(meter(0.61, 5, true)).toBe('###--');
    expect(meter(2, 4, false)).toBe('▰▰▰▰');
    expect(formatTokens(950)).toBe('950');
    expect(formatTokens(1_540)).toBe('1.5k');
    expect(formatTokens(18_200)).toBe('18k');
    expect(formatTokens(1_250_000)).toBe('1.3M');
  });

  it('context comes from the last step of the last assistant message', () => {
    const m = {
      ...message('a1', 'assistant'),
      parts: [
        { type: 'step_finish', usage: { ...COST, input: 1000 } },
        { type: 'step_finish', usage: { ...COST, input: 5000 } },
      ],
    } as unknown as Message;
    expect(lastRequestTokens(m)).toBe(5000);
    const s = reducer(initialState({}), { type: 'event', event: ev('message.completed', { message: m }) });
    expect(s.contextTokens).toBe(5000);
  });
});

describe('S5.3 AC3: mode badges', () => {
  it('YOLO red, PLAN blue, EDITS amber, none for default', () => {
    expect(modeBadge('auto', 'build')).toEqual({ text: 'YOLO', token: 'danger' });
    expect(modeBadge('plan', 'build')?.text).toBe('PLAN');
    expect(modeBadge('default', 'plan')?.text).toBe('PLAN');
    expect(modeBadge('acceptEdits', 'build')?.text).toBe('EDITS');
    expect(modeBadge('default', 'build')).toBeUndefined();
    expect(bar(120, { mode: 'auto' })).toContain(' YOLO ');
  });
});

const instances: { unmount: () => void }[] = [];
afterEach(() => {
  for (const i of instances.splice(0)) i.unmount();
  vi.restoreAllMocks();
});

function mount(client: FakeClient, columns: number, extra: Partial<Parameters<typeof App>[0]> = {}) {
  const stdout = new FakeStdout();
  stdout.columns = columns;
  const stdin = new FakeStdin();
  const instance = render(
    <Themed>
      <App client={client.asCore()} cwd="/work/demo" project="demo" model="mock/m" frameMs={0} {...extra} />
    </Themed>,
    {
      stdout: stdout as unknown as NodeJS.WriteStream,
      stdin: stdin as unknown as NodeJS.ReadStream,
      exitOnCtrlC: false,
      patchConsole: false,
    },
  );
  instances.push(instance);
  return { stdout, stdin };
}

const TODOS = [
  { id: '1', content: 'Inspect flow', status: 'completed' as const },
  { id: '2', content: 'Add service', status: 'in_progress' as const },
  { id: '3', content: 'Wire routes', status: 'pending' as const },
];

/** The last full frame Ink wrote (from the last welcome-less redraw). */
const lastFrame = (out: string) => plain(out).split('Thinking…').at(-1) ?? '';

describe('S6.6 AC2: todo panel', () => {
  it('renders a titled checklist', () => {
    const out = plain(
      renderToString(
        <Themed>
          <TodoPanel todos={TODOS} />
        </Themed>,
        { columns: 80 },
      ),
    );
    expect(out).toContain('Todo 1/3');
    expect(out).toContain('☑ Inspect flow');
    expect(out).toContain('◐ Add service');
    expect(out).toContain('☐ Wire routes');
  });

  it('docks right at ≥ 120 columns, beside the live region', async () => {
    const client = new FakeClient();
    const { stdout } = mount(client, 130, { firstPrompt: 'go' });
    await tick(30);
    client.emit(ev('todo.updated', { todos: TODOS }));
    await tick(60);
    const lines = plain(stdout.output).split('\n');
    const top = lines.findLastIndex((l) => l.includes('Thinking…') && l.includes('┌'));
    expect(top).toBeGreaterThan(-1);
    expect(lines[top + 1]).toMatch(/^\s+│ Todo 1\/3\s+│$/);
  });

  it('inline under 120 columns; Ctrl+T hides and shows it', async () => {
    const client = new FakeClient();
    const { stdout, stdin } = mount(client, 100, { firstPrompt: 'go' });
    await tick(30);
    client.emit(ev('todo.updated', { todos: TODOS }));
    await tick(60);
    const inline = plain(stdout.output).split('\n');
    expect(inline.some((l) => l.includes('Thinking…') && l.includes('┌'))).toBe(false);
    expect(inline.some((l) => l.includes('Todo 1/3'))).toBe(true);
    stdin.write('\u0014');
    await tick(80);
    expect(lastFrame(stdout.output)).toContain('Todo 1/3 · ctrl+t to show');
    expect(lastFrame(stdout.output)).not.toContain('Wire routes');
    stdin.write('\u0014');
    await tick(80);
    expect(lastFrame(stdout.output)).toContain('Wire routes');
  });
});

describe('S6.6 AC3: notifications', () => {
  it('bell writes BEL; off does nothing; os uses the platform command', () => {
    const writes: string[] = [];
    createNotifier('bell', { write: (s) => writes.push(s) })('t', 'b');
    createNotifier('off', { write: (s) => writes.push(s) })('t', 'b');
    expect(writes).toEqual(['\u0007']);
    expect(osNotifyCommand('darwin', 'samcode', 'Say "hi"')?.[1][1]).toBe(
      'display notification "Say \\"hi\\"" with title "samcode"',
    );
    expect(osNotifyCommand('linux', 'a', 'b')?.[0]).toBe('notify-send');
    expect(osNotifyCommand('win32', 'a', "it's")?.[1].at(-1)).toContain("'it''s'");
    expect(osNotifyCommand('aix', 'a', 'b')).toBeUndefined();
    const ran: string[] = [];
    const run = ((cmd: string) => {
      ran.push(cmd);
      return { on: () => undefined, unref: () => undefined };
    }) as never;
    createNotifier('os', { platform: 'linux', run, write: (s) => writes.push(s) })('t', 'b');
    expect(ran).toEqual(['notify-send']);
  });

  it('notifies when a turn longer than 30 s finishes or asks for permission, not for short ones', async () => {
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const notify = vi.fn();
    const client = new FakeClient();
    const { stdin } = mount(client, 100, { notify, firstPrompt: 'short' });
    await tick(30);
    client.emit(ev('turn.completed', { turnId: 't0', state: 'done' }));
    await tick(30);
    expect(notify).not.toHaveBeenCalled();
    // Long turn: asks for permission after 31 s, then finishes.
    stdin.write('long');
    await tick(30);
    stdin.write('\r');
    await tick(30);
    client.emit(ev('message.created', { message: message('a1', 'assistant') }));
    await tick(30);
    now += 31_000;
    client.emit(
      ev('permission.asked', {
        requestId: 'r1',
        callId: 'c1',
        tool: 'bash',
        input: { command: 'npm test' },
        suggestion: 'npm test*',
      } as never),
    );
    await tick(30);
    expect(notify).toHaveBeenCalledWith('samcode', 'Needs your permission: bash');
    client.emit(ev('turn.completed', { turnId: 't1', state: 'done' }));
    await tick(30);
    expect(notify).toHaveBeenLastCalledWith('samcode', 'Finished: demo');
  });
});
