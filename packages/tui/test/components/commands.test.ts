import { describe, expect, it, vi } from 'vitest';
import { BUILTIN_COMMANDS } from '../../src/commands/builtin.js';
import {
  type CommandContext,
  commandLines,
  runSlashCommand as runWith,
  suggestCommands as suggestWith,
} from '../../src/commands/registry.js';

const runSlashCommand = (line: string, c: CommandContext) => runWith(line, c, BUILTIN_COMMANDS);
const suggestCommands = (text: string) => suggestWith(text, BUILTIN_COMMANDS);
const helpText = () => commandLines(BUILTIN_COMMANDS).join('\n');

function ctx() {
  const notes: [string, string | undefined][] = [];
  const c: CommandContext = {
    note: (t, tone) => notes.push([t, tone]),
    openModelPicker: vi.fn(),
    openLogin: vi.fn(),
    setModel: vi.fn(async () => undefined),
    openPicker: vi.fn(),
    setAgent: vi.fn(async () => undefined),
    setTheme: vi.fn(async () => undefined),
    newSession: vi.fn(async () => undefined),
    setReasoning: vi.fn(),
    openSetup: vi.fn(),
    openRewind: vi.fn(),
    openSettings: vi.fn(),
    showInfo: vi.fn(),
    snapshot: () => ({ cwd: '/w', agent: 'build', mode: 'default' }),
    client: {
      getConfig: async () => ({}),
      listProviders: async () => [],
      mcpStatus: async () => [],
      compact: async () => ({ action: 'summarised' as const }),
      undo: async () => {},
    },
    exit: vi.fn(),
  };
  return { c, notes };
}

describe('slash commands', () => {
  it('/agent, /theme and /resume open pickers; with a name they switch', async () => {
    const { c } = ctx();
    await runSlashCommand('/agent', c);
    await runSlashCommand('/theme', c);
    await runSlashCommand('/resume', c);
    expect(c.openPicker).toHaveBeenNthCalledWith(1, 'agent');
    expect(c.openPicker).toHaveBeenNthCalledWith(2, 'theme');
    expect(c.openPicker).toHaveBeenNthCalledWith(3, 'sessions');
    await runSlashCommand('/agent plan', c);
    await runSlashCommand('/theme nord', c);
    expect(c.setAgent).toHaveBeenCalledWith('plan');
    expect(c.setTheme).toHaveBeenCalledWith('nord');
  });

  it('/model opens the picker; /model <ref> sets it; a bad ref is refused', async () => {
    const { c, notes } = ctx();
    await runSlashCommand('/model', c);
    expect(c.openModelPicker).toHaveBeenCalled();
    await runSlashCommand('/model openai/gpt-5.2', c);
    expect(c.setModel).toHaveBeenCalledWith('openai/gpt-5.2');
    await runSlashCommand('/model gpt', c);
    expect(notes.at(-1)?.[1]).toBe('error');
  });

  it('/login and /logout open the dialog, with an optional provider', async () => {
    const { c } = ctx();
    await runSlashCommand('/login', c);
    await runSlashCommand('/login openrouter', c);
    await runSlashCommand('/logout anthropic', c);
    expect(vi.mocked(c.openLogin).mock.calls).toEqual([
      ['login', undefined],
      ['login', 'openrouter'],
      ['logout', 'anthropic'],
    ]);
  });

  it('has every [S11] §4 command; placeholders name their task when run', async () => {
    const spec = [
      'help',
      'new',
      'resume',
      'rename',
      'export',
      'model',
      'agent',
      'think',
      'compact',
      'undo',
      'rewind',
      'init',
      'memory',
      'cost',
      'status',
      'permissions',
      'mcp',
      'theme',
      'settings',
      'setup',
      'keys',
      'login',
      'logout',
      'commit',
      'review',
      'doctor',
      'bug',
      'quit',
    ];
    expect(
      suggestCommands('/')
        ?.map((c) => c.name)
        .sort(),
    ).toEqual([...spec].sort());
    const { c, notes } = ctx();
    await runSlashCommand('/doctor', c);
    expect(notes.at(-1)).toEqual(['/doctor arrives in Build Plan Task 8.5.', 'info']);
  });

  it('/help lists every command from the registry', () => {
    const help = helpText();
    for (const s of [
      '/model [provider/model]',
      '/new, /clear',
      '/login [provider]',
      '/logout [provider]',
      '/quit, /exit',
      'Coming later',
      '(Task 8.5)',
    ])
      expect(help).toContain(s);
  });

  it('aliases, unknown commands and errors', async () => {
    const { c, notes } = ctx();
    await runSlashCommand('/clear', c);
    expect(c.newSession).toHaveBeenCalled();
    await runSlashCommand('/EXIT', c);
    expect(c.exit).toHaveBeenCalled();
    await runSlashCommand('/nope', c);
    expect(notes.at(-1)).toEqual(['Unknown command /nope. Try /help', 'error']);
    c.newSession = async () => {
      throw new Error('disk full');
    };
    await runSlashCommand('/new', c);
    expect(notes.at(-1)).toEqual(['disk full', 'error']);
  });
});

describe('/ menu suggestions', () => {
  const names = (text: string) => suggestCommands(text)?.map((c) => c.name);
  it('lists every command for a bare slash and filters by prefix, aliases after names', () => {
    // Working commands first, then the [S11] §4 placeholders.
    expect(names('/')?.slice(0, 6)).toEqual(['model', 'new', 'login', 'logout', 'help', 'quit']);
    expect(names('/')).toHaveLength(28);
    expect(names('/m')).toEqual(['model', 'memory', 'mcp']);
    expect(names('/lo')).toEqual(['login', 'logout']);
    expect(names('/c')).toEqual(['cost', 'compact', 'new', 'commit']);
    expect(names('/e')).toEqual(['export', 'quit']);
    expect(names('/zzz')).toEqual([]);
  });
  it('closes once there are arguments or the text is not a command', () => {
    expect(names('/model openai/gpt-5.2')).toBeUndefined();
    expect(names('hello /m')).toBeUndefined();
    expect(names('')).toBeUndefined();
  });
});
