/**
 * [S04] S6.4 acceptance: AC1 multi-line, history ↑/↓ (persisted), Ctrl+R, Ctrl+G; AC2 `@` files,
 * `/` palette, `!` shell, `#` memory; AC3 image attachments; AC4 queueing while the agent works.
 * Plus Esc Esc clears and Ctrl+D quits.
 */
import { render } from 'ink';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/app.js';
import { editInEditor, editorCommand } from '../../src/input/editor.js';
import { pushHistory, searchHistory } from '../../src/input/history.js';
import { imageMentions, insertMention, mentionAt, pastedImagePath, rankFiles } from '../../src/input/mentions.js';
import type { InputServices } from '../../src/input/services.js';
import { buildPrompt, submitKind } from '../../src/input/submit.js';
import { ev, FakeClient, FakeStdin, FakeStdout, message, plain, Themed, tick } from '../helpers.js';

const instances: { unmount: () => void }[] = [];
afterEach(() => {
  for (const i of instances.splice(0)) i.unmount();
});

function mount(client: FakeClient, extra: Partial<Parameters<typeof App>[0]> = {}) {
  const stdout = new FakeStdout();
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
  const frame = () => plain(stdout.writes.findLast((w) => plain(w).trim().length > 0) ?? '');
  return { stdout, stdin, frame, instance };
}

const type = async (stdin: FakeStdin, ...keys: string[]) => {
  for (const k of keys) {
    stdin.write(k);
    await tick(40);
  }
};
const promptTexts = (client: FakeClient) =>
  client.called('prompt').map((a) => (a[1] as { parts: { text?: string }[] }).parts[0]?.text);

describe('S6.4 AC1: multi-line, history, Ctrl+R, Ctrl+G', () => {
  it('Shift+Enter and \\+Enter add lines; Enter sends', async () => {
    const client = new FakeClient();
    const { stdin } = mount(client);
    await tick();
    await type(stdin, 'one', '\u001b[13;2u', 'two\\', '\r', 'three', '\r');
    await tick(50);
    expect(promptTexts(client)).toEqual(['one\ntwo\nthree']);
  });

  it('↑ on an empty input recalls persisted history; sending appends to it', async () => {
    const appended: string[] = [];
    const input: InputServices = {
      history: { load: async () => ['older prompt', 'last prompt'], append: async (t) => void appended.push(t) },
    };
    const client = new FakeClient();
    const { stdin, frame } = mount(client, { input });
    await tick(40);
    await type(stdin, '\u001b[A');
    expect(frame()).toContain('last prompt');
    await type(stdin, '\u001b[A');
    expect(frame()).toContain('older prompt');
    await type(stdin, '\u001b[B', '\u001b[B');
    expect(frame()).toContain('Ask anything');
    await type(stdin, 'fresh', '\r');
    expect(appended).toEqual(['fresh']);
  });

  it('Ctrl+R searches history, newest first; Ctrl+R again goes older; ⏎ takes it', async () => {
    const input: InputServices = {
      history: {
        load: async () => ['run tests in api', 'fix lint', 'run tests in web'],
        append: async () => undefined,
      },
    };
    const client = new FakeClient();
    const { stdin, frame } = mount(client, { input });
    await tick(40);
    await type(stdin, '\u0012', 'tests');
    expect(frame()).toContain('search history: tests → run tests in web');
    await type(stdin, '\u0012');
    expect(frame()).toContain('→ run tests in api');
    await type(stdin, '\r', '\r');
    expect(promptTexts(client)).toEqual(['run tests in api']);
    expect(searchHistory(['a', 'b'], 'zzz')).toBe(-1);
    expect(pushHistory(['x'], 'x')).toEqual(['x']);
  });

  it('Ctrl+G: $VISUAL/$EDITOR, then the saved text', () => {
    expect(editorCommand({ VISUAL: 'code --wait', EDITOR: 'vim' })).toBe('code --wait');
    expect(editorCommand({}, 'win32')).toBe('notepad');
    expect(editorCommand({}, 'darwin')).toBe('vi');
    const run = vi.fn((cmd: string) => {
      const file = /"(.+)"/.exec(cmd)?.[1] ?? '';
      require('node:fs').writeFileSync(file, 'edited in editor\n');
      return { status: 0 };
    });
    expect(editInEditor('draft', { env: { EDITOR: 'nano' }, run: run as never })).toBe('edited in editor');
    expect(run.mock.calls[0]?.[0]).toMatch(/^nano ".+PROMPT\.md"$/);
    const fail = vi.fn(() => ({ status: 1 }));
    expect(editInEditor('draft', { run: fail as never })).toBeUndefined();
  });
});

describe('S6.4 AC2: @ files, / palette, ! shell, # memory', () => {
  it('@ opens a fuzzy file menu; Tab inserts the mention', async () => {
    const input: InputServices = { listFiles: async () => ['README.md', 'src/app.ts', 'src/components/App.tsx'] };
    const client = new FakeClient();
    const { stdin, frame } = mount(client, { input });
    await tick();
    await type(stdin, 'look at @appts');
    expect(frame()).toContain('› @src/app.ts');
    await type(stdin, '\t', 'please', '\r');
    expect(promptTexts(client)).toEqual(['look at @src/app.ts please']);
  });

  it('mention helpers', () => {
    expect(mentionAt({ text: 'see @src/a', cursor: 10 })).toEqual({ start: 4, query: 'src/a' });
    expect(mentionAt({ text: 'mail a@b.c', cursor: 10 })).toBeUndefined();
    expect(insertMention({ text: 'see @sr', cursor: 7 }, 4, 'src/my file.ts')).toEqual({
      text: 'see @"src/my file.ts" ',
      cursor: 22,
    });
    expect(rankFiles(['a/b/c.ts', 'x.ts'], '')).toEqual(['x.ts', 'a/b/c.ts']);
  });

  it('! runs a shell command without a model call; # says memory comes later', async () => {
    const runShell = vi.fn(async () => ({ output: 'hello.txt', exitCode: 0 }));
    const client = new FakeClient();
    const { stdin, stdout, frame } = mount(client, { input: { runShell } });
    await tick();
    await type(stdin, '!ls');
    expect(frame()).toContain('shell · ⏎ runs it here');
    await type(stdin, '\r');
    await tick(50);
    expect(runShell).toHaveBeenCalledWith('ls', expect.any(AbortSignal));
    expect(plain(stdout.output)).toContain('! ls  (exit 0)');
    expect(plain(stdout.output)).toContain('hello.txt');
    await type(stdin, '# remember tabs', '\r');
    expect(plain(stdout.output)).toContain('Saving memories with # arrives');
    expect(client.called('prompt')).toEqual([]);
    expect(submitKind(' /help')).toBe('command');
  });
});

describe('S6.4 AC3: images', () => {
  const png = { data: 'iVBORw0KGgo=', mime: 'image/png' };

  it('@image.png becomes an image part for vision models', async () => {
    const readImage = vi.fn(async () => png);
    const built = await buildPrompt('what is in @shot.png?', { services: { readImage }, vision: true });
    expect(built.parts).toEqual([
      { type: 'text', text: 'what is in @shot.png?' },
      { type: 'image', ...png },
    ]);
    expect(readImage).toHaveBeenCalledWith('shot.png');
  });

  it('non-vision models get a warning and no image; unreadable files are reported', async () => {
    const readImage = vi.fn(async () => undefined);
    const none = await buildPrompt('see @a.png', { services: { readImage }, vision: false, model: 'x/text' });
    expect(none.parts).toHaveLength(1);
    expect(none.notes[0]?.text).toContain('x/text cannot see images');
    const bad = await buildPrompt('see @a.png', { services: { readImage }, vision: true });
    expect(bad.notes[0]?.text).toContain('Could not attach a.png');
  });

  it('a dropped image path becomes a mention and shows as a chip', async () => {
    expect(pastedImagePath("'/Users/me/My Shots/a.png'")).toBe('/Users/me/My Shots/a.png');
    expect(pastedImagePath('/tmp/x\\ y.jpg')).toBe('/tmp/x y.jpg');
    expect(pastedImagePath('just text')).toBeUndefined();
    expect(imageMentions('@a.png and @"b c.webp" and @src/x.ts')).toEqual(['a.png', 'b c.webp']);
    const client = new FakeClient();
    const { stdin, frame } = mount(client);
    await tick();
    stdin.write('\u001b[200~/tmp/shot.png\u001b[201~');
    await tick(60);
    expect(frame()).toContain('@/tmp/shot.png');
    expect(frame()).toContain('[image 1: shot.png]');
  });
});

describe('S6.4 AC4: typing while the agent works queues the message', () => {
  it('sends with queue: true, shows it as queued, and drops it once the turn takes it', async () => {
    const client = new FakeClient();
    const { stdin, frame } = mount(client, { firstPrompt: 'start' });
    await tick(40);
    await type(stdin, 'also this', '\r');
    await tick(40);
    const second = client.called('prompt')[1]?.[1] as { queue?: boolean };
    expect(second.queue).toBe(true);
    expect(frame()).toContain('↳ also this · queued');
    client.emit(ev('message.created', { message: message('u2', 'user', 'also this') }));
    await tick(60);
    expect(frame()).not.toContain('· queued');
  });

  it('what the turn did not take goes back into the input', async () => {
    const client = new FakeClient();
    const { stdin, frame } = mount(client, { firstPrompt: 'start' });
    await tick(40);
    await type(stdin, 'not taken', '\r');
    client.emit(ev('turn.completed', { turnId: 't1', state: 'interrupted' }));
    await tick(80);
    expect(frame()).toContain('│ › not taken');
  });
});

describe('Esc and Ctrl+D', () => {
  it('Esc Esc clears the input; Ctrl+D on an empty input quits', async () => {
    const client = new FakeClient();
    const { stdin, stdout, frame } = mount(client);
    await tick();
    await type(stdin, 'draft');
    stdin.write('\u001b');
    await tick(150);
    stdin.write('\u001b');
    await tick(80);
    expect(frame()).toContain('Ask anything');
    // Ink's waitUntilExit does not settle with the fake streams; after exit the app stops reading keys.
    stdin.write('\u0004');
    await tick(80);
    await type(stdin, 'after-exit');
    expect(plain(stdout.output)).not.toContain('after-exit');
  });
});
