import { describe, expect, it, vi } from 'vitest';
import { type CommandContext, runSlashCommand, suggestCommands } from '../../src/commands/builtin.js';

function ctx() {
  const notes: [string, string | undefined][] = [];
  const c: CommandContext = {
    note: (t, tone) => notes.push([t, tone]),
    openModelPicker: vi.fn(),
    setModel: vi.fn(async () => undefined),
    newSession: vi.fn(async () => undefined),
    exit: vi.fn(),
  };
  return { c, notes };
}

describe('slash commands', () => {
  it('/model opens the picker; /model <ref> sets it; a bad ref is refused', async () => {
    const { c, notes } = ctx();
    await runSlashCommand('/model', c);
    expect(c.openModelPicker).toHaveBeenCalled();
    await runSlashCommand('/model openai/gpt-5.2', c);
    expect(c.setModel).toHaveBeenCalledWith('openai/gpt-5.2');
    await runSlashCommand('/model gpt', c);
    expect(notes.at(-1)?.[1]).toBe('error');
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
    expect(names('/')).toEqual(['model', 'new', 'help', 'quit']);
    expect(names('/m')).toEqual(['model']);
    expect(names('/c')).toEqual(['new']);
    expect(names('/e')).toEqual(['quit']);
    expect(names('/zzz')).toEqual([]);
  });
  it('closes once there are arguments or the text is not a command', () => {
    expect(names('/model openai/gpt-5.2')).toBeUndefined();
    expect(names('hello /m')).toBeUndefined();
    expect(names('')).toBeUndefined();
  });
});
