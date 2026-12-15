/**
 * [S04] S6.5 acceptance: AC1 permission dialog (diff / command / domain, options 1–5, editable
 * pattern), AC2 pickers (fuzzy, keyboard only: model, agent, session, theme), AC3 ask_user; plus
 * the dialog queue.
 */
import type { ModelRef, PermissionAnswer } from '@samcode-code/core';
import { render } from 'ink';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Picker, rankItems } from '../../src/components/Picker.js';
import { agentItems } from '../../src/dialogs/AgentPicker.js';
import { AskUser } from '../../src/dialogs/AskUser.js';
import { ModelPicker, modelItems, pushRecent, toggleFavourite } from '../../src/dialogs/ModelPicker.js';
import { PermissionDialog, previewOf } from '../../src/dialogs/PermissionDialog.js';
import { relativeDate, sessionItems } from '../../src/dialogs/SessionPicker.js';
import { ThemePicker, themeItems } from '../../src/dialogs/ThemePicker.js';
import { initialState, reducer } from '../../src/state/reducer.js';
import { ThemeProvider, themeContextValue } from '../../src/theme/context.js';
import { loadTheme } from '../../src/theme/engine.js';
import { ev, FakeStdin, FakeStdout, MODELS, plain, Themed, tick } from '../helpers.js';

const instances: { unmount: () => void }[] = [];
afterEach(() => {
  for (const i of instances.splice(0)) i.unmount();
});

function mount(el: ReactElement, wrap = true) {
  const stdout = new FakeStdout();
  const stdin = new FakeStdin();
  const instance = render(wrap ? <Themed>{el}</Themed> : el, {
    stdout: stdout as unknown as NodeJS.WriteStream,
    stdin: stdin as unknown as NodeJS.ReadStream,
    exitOnCtrlC: false,
    patchConsole: false,
  });
  instances.push(instance);
  // The last full frame Ink wrote (skip cursor-only writes).
  const frame = () => plain(stdout.writes.findLast((w) => plain(w).trim().length > 0) ?? '');
  return { stdout, stdin, frame };
}

const DIFF = '--- a/x.ts\n+++ b/x.ts\n@@ -1,2 +1,2 @@\n a\n-const port = 1;\n+const port = 2;\n';
const ask = (over: Record<string, unknown> = {}) =>
  ({
    kind: 'permission',
    requestId: 'r1',
    callId: 'c1',
    tool: 'bash',
    input: {},
    subject: { tool: 'bash', value: 'npm test -- --watch=false' },
    suggestedPattern: 'npm test*',
    ...over,
  }) as never;

describe('S6.5 AC1: permission dialog', () => {
  it('classifies the preview: diff, domain, command', () => {
    expect(previewOf({ tool: 'edit', preview: DIFF }).kind).toBe('diff');
    expect(previewOf({ tool: 'web_fetch', subject: { tool: 'web_fetch', value: 'https://docs.x.dev/a?b' } })).toEqual({
      kind: 'domain',
      text: 'docs.x.dev',
    });
    expect(previewOf({ tool: 'bash', subject: { tool: 'bash', value: 'ls -la' } })).toEqual({
      kind: 'text',
      text: 'ls -la',
    });
  });

  it('shows the diff with line numbers, the command in full, or the domain', async () => {
    const edit = mount(
      <PermissionDialog request={ask({ tool: 'edit', preview: DIFF })} width={80} onAnswer={() => undefined} />,
    );
    await tick();
    expect(edit.frame()).toContain('⚠ Allow edit?');
    expect(edit.frame()).toMatch(/2 {3}- const port = 1;/);
    const bash = mount(<PermissionDialog request={ask()} width={80} onAnswer={() => undefined} />);
    await tick();
    expect(bash.frame()).toContain('npm test -- --watch=false');
    const web = mount(
      <PermissionDialog
        request={ask({ tool: 'web_fetch', subject: { tool: 'web_fetch', value: 'https://example.org/x' } })}
        width={80}
        onAnswer={() => undefined}
      />,
    );
    await tick();
    expect(web.frame()).toContain('Domain: example.org');
  });

  it('keys 1–5 answer; option 2 stores the rule; Esc denies', async () => {
    const answers: PermissionAnswer[] = [];
    for (const key of ['1', '2', '3', '4', '\u001b']) {
      const { stdin } = mount(<PermissionDialog request={ask()} width={80} onAnswer={(a) => answers.push(a)} />);
      await tick();
      stdin.write(key);
      await tick();
    }
    expect(answers).toEqual([
      { answer: 'once' },
      { answer: 'session', pattern: 'npm test*' },
      { answer: 'project', pattern: 'npm test*' },
      { answer: 'deny' },
      { answer: 'deny' },
    ]);
  });

  it('Tab edits the session pattern before answering', async () => {
    const answers: PermissionAnswer[] = [];
    const { stdin, frame } = mount(<PermissionDialog request={ask()} width={80} onAnswer={(a) => answers.push(a)} />);
    await tick();
    expect(frame()).toContain('tab edits the rule');
    stdin.write('\t');
    await tick(60);
    expect(frame()).toContain('npm test*');
    for (let i = 0; i < 9; i++) stdin.write('\u007f');
    await tick(30);
    stdin.write('npm run *');
    await tick(30);
    stdin.write('\r');
    await tick(60);
    expect(frame()).toContain('Rule: npm run *');
    stdin.write('2');
    await tick();
    expect(answers).toEqual([{ answer: 'session', pattern: 'npm run *' }]);
  });

  it('option 5 asks for feedback', async () => {
    const answers: PermissionAnswer[] = [];
    const { stdin } = mount(<PermissionDialog request={ask()} width={80} onAnswer={(a) => answers.push(a)} />);
    await tick();
    stdin.write('5');
    await tick(60);
    stdin.write('use pnpm');
    await tick(30);
    stdin.write('\r');
    await tick();
    expect(answers).toEqual([{ answer: 'deny', feedback: 'use pnpm' }]);
  });

  it('dialogs queue in request order, one at a time', () => {
    let s = initialState({});
    const asked = (id: string) =>
      ev('permission.asked', { requestId: id, callId: `c${id}`, tool: 'bash', input: {} } as never);
    s = reducer(s, { type: 'events', events: [asked('a'), asked('b')] });
    s = reducer(s, { type: 'event', event: ev('question.asked', { requestId: 'q', question: 'Why?' }) });
    expect(s.dialogs.map((d) => ('requestId' in d ? d.requestId : d.kind))).toEqual(['a', 'b', 'q']);
    s = reducer(s, { type: 'answered', requestId: 'a' });
    expect(s.dialogs[0]).toMatchObject({ requestId: 'b' });
  });
});

describe('S6.5 AC2: pickers with fuzzy search, keyboard only', () => {
  const items = ['anthropic/claude-sonnet-5-5', 'openai/gpt-5.2', 'openrouter/deepseek/deepseek-v4-flash'].map(
    (id) => ({
      id,
      label: id,
    }),
  );

  it('fuzzy ranking: subsequences match, best first, one row per value', () => {
    expect(rankItems(items, 'dsv4').map((i) => i.id)).toEqual(['openrouter/deepseek/deepseek-v4-flash']);
    expect(rankItems(items, 'gpt')[0]?.id).toBe('openai/gpt-5.2');
    expect(rankItems(items, '')).toHaveLength(3);
    const dup = [
      { id: 'Fav|a/b', value: 'a/b', label: 'a/b' },
      { id: 'p|a/b', value: 'a/b', label: 'a/b' },
    ];
    expect(rankItems(dup, 'a/b')).toHaveLength(1);
  });

  it('↑↓ and ⏎ select; Esc closes; typing filters', async () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    const { stdin, frame } = mount(
      <Picker title="Pick" items={items} width={80} onSelect={onSelect} onClose={onClose} />,
    );
    await tick();
    stdin.write('\u001b[B');
    await tick(60);
    stdin.write('\r');
    await tick();
    expect(onSelect).toHaveBeenLastCalledWith(items[1]);
    stdin.write('sonnet');
    await tick(60);
    expect(frame()).toContain('anthropic/claude-sonnet-5-5');
    expect(frame()).not.toContain('openai/gpt-5.2');
    stdin.write('\u001b');
    await tick(60);
    expect(onClose).toHaveBeenCalled();
  });

  it('model picker: Favourites, Recent, providers; columns and tags; Tab toggles a favourite', async () => {
    const free = MODELS[0]?.ref as ModelRef;
    let prefs = toggleFavourite({ favourites: [], recent: [] }, 'openai/gpt-5.2' as ModelRef);
    prefs = pushRecent(prefs, free);
    const rows = modelItems(MODELS, prefs, free);
    expect(rows.map((r) => r.group)).toEqual(['Favourites', 'Recent', 'Free', 'openrouter', 'anthropic', 'openai']);
    // Free models with tools get their own group near the top, and "free" finds them.
    expect(rows.find((r) => r.group === 'Free')).toMatchObject({ value: free });
    expect(rows.find((r) => r.group === 'Free')?.search).toContain('free');
    expect(rows[1]).toMatchObject({ detail: '128k  free', marker: '✓ current' });
    expect(rows[0]?.marker).toBe('★');
    const saved: unknown[] = [];
    const store = { load: async () => prefs, save: async (p: unknown) => void saved.push(p) };
    const { stdin, frame } = mount(
      <ModelPicker
        load={async () => MODELS}
        prefs={store}
        width={100}
        onSelect={() => undefined}
        onClose={() => undefined}
      />,
    );
    await tick(60);
    expect(frame()).toContain('Favourites');
    expect(frame()).toContain('128k  $2 / $8');
    stdin.write('\t');
    await tick(60);
    expect(saved).toEqual([{ favourites: [], recent: [free] }]);
  });

  it('recent list is deduplicated and capped at 5', () => {
    let p = { favourites: [] as ModelRef[], recent: [] as ModelRef[] };
    for (const r of ['a/1', 'a/2', 'a/3', 'a/4', 'a/5', 'a/6', 'a/2']) p = pushRecent(p, r as ModelRef);
    expect(p.recent).toEqual(['a/2', 'a/6', 'a/5', 'a/4', 'a/3']);
  });

  it('agent picker: primary agents with descriptions and colours', () => {
    const rows = agentItems(
      [
        { name: 'build', description: 'Builds things', mode: 'primary' },
        { name: 'plan', description: 'Plans', mode: 'primary' },
        { name: 'explore', description: 'Sub', mode: 'subagent' },
      ],
      'build',
    );
    expect(rows.map((r) => r.id)).toEqual(['build', 'plan']);
    expect(rows[1]).toMatchObject({ color: 'agent.plan', description: 'Plans' });
    expect(rows[0]?.marker).toContain('current');
  });

  it('session picker rows: title, relative date, model, cost', () => {
    const now = Date.parse('2026-12-14T12:00:00Z');
    expect(relativeDate('2026-12-14T11:55:00Z', now)).toBe('5m ago');
    expect(relativeDate('2026-12-12T12:00:00Z', now)).toBe('2d ago');
    const rows = sessionItems(
      [
        {
          id: 's1',
          title: 'Fix login',
          cwd: '/w',
          createdAt: '2026-12-14T09:00:00Z',
          updatedAt: '2026-12-14T09:00:00Z',
          agent: 'build',
          model: 'a/b' as ModelRef,
          status: 'idle',
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, costUsd: 0.42 },
        } as never,
      ],
      now,
    );
    expect(rows[0]).toMatchObject({ label: 'Fix login', detail: '3h ago', tags: ['a/b', '$0.42'] });
  });

  it('theme picker previews while moving and restores on Esc', async () => {
    const preview = vi.fn();
    const { theme } = loadTheme('samcode-dark', { depth: 'none', background: 'dark' });
    const value = { ...themeContextValue(theme), preview };
    const onClose = vi.fn();
    expect(themeItems('nord').find((i) => i.id === 'nord')?.marker).toContain('current');
    const { stdin } = mount(
      <ThemeProvider value={value}>
        <ThemePicker current="samcode-dark" width={80} onSelect={() => undefined} onClose={onClose} />
      </ThemeProvider>,
      false,
    );
    await tick(60);
    expect(preview).toHaveBeenLastCalledWith('samcode-dark');
    stdin.write('\u001b[B');
    await tick(60);
    expect(preview).toHaveBeenLastCalledWith('samcode-light');
    stdin.write('\u001b');
    await tick(60);
    expect(preview).toHaveBeenLastCalledWith(undefined);
    expect(onClose).toHaveBeenCalled();
  });
});

describe('S6.5 AC3: ask_user', () => {
  const q = (over: Record<string, unknown> = {}) =>
    ({ kind: 'question', requestId: 'q1', question: 'Which DB?', options: ['Postgres', 'SQLite'], ...over }) as never;

  it('options by number or ⏎; typed text; Esc cancels', async () => {
    const answers: unknown[] = [];
    const skip = vi.fn();
    const a = mount(<AskUser request={q()} width={80} onAnswer={(x) => answers.push(x)} onSkip={skip} />);
    await tick();
    a.stdin.write('2');
    await tick();
    const b = mount(
      <AskUser request={q({ options: undefined })} width={80} onAnswer={(x) => answers.push(x)} onSkip={skip} />,
    );
    await tick();
    b.stdin.write('MySQL');
    await tick(30);
    b.stdin.write('\r');
    await tick();
    const c = mount(<AskUser request={q()} width={80} onAnswer={(x) => answers.push(x)} onSkip={skip} />);
    await tick();
    c.stdin.write('\u001b');
    await tick(60);
    expect(answers).toEqual(['SQLite', 'MySQL']);
    expect(skip).toHaveBeenCalledTimes(1);
  });

  it('multiple: Space and numbers tick, ⏎ sends the ticked options', async () => {
    const answers: unknown[] = [];
    const { stdin, frame } = mount(
      <AskUser
        request={q({ multiple: true, options: ['a', 'b', 'c'] })}
        width={80}
        onAnswer={(x) => answers.push(x)}
        onSkip={() => undefined}
      />,
    );
    await tick();
    stdin.write(' ');
    await tick(30);
    stdin.write('3');
    await tick(60);
    expect(frame()).toContain('☑ 1. a');
    expect(frame()).toContain('☐ 2. b');
    stdin.write('\r');
    await tick();
    expect(answers).toEqual([['a', 'c']]);
  });
});
