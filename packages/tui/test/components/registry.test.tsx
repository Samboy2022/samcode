/**
 * Task 4.9: the slash command registry. Each wired command dispatches; `/help` and `?` open the help
 * dialog with commands and keys; `/cost` shows session / today / month; `/think` reaches the prompt.
 */
import type { UsageTotals } from '@samcode-code/core';
import { render } from 'ink';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/app.js';
import { BUILTIN_COMMANDS } from '../../src/commands/builtin.js';
import { costText, keysText } from '../../src/commands/info.js';
import { type CommandContext, type HostInfo, runSlashCommand } from '../../src/commands/registry.js';
import { FakeClient, FakeStdin, FakeStdout, plain, Themed, tick } from '../helpers.js';

const instances: { unmount: () => void }[] = [];
afterEach(() => {
  for (const i of instances.splice(0)) i.unmount();
});

const usage = (costUsd: number, input = 1000, output = 200, unpriced: string[] = []): UsageTotals =>
  ({ input, output, cacheRead: 0, cacheWrite: 0, reasoning: 0, costUsd, unpriced }) as UsageTotals;

class ConfiguredClient extends FakeClient {
  override async getConfig() {
    return { permission: { mode: 'default', bash: { 'git push *': 'ask', 'npm test': 'allow' }, webfetch: 'deny' } };
  }
  async listProviders() {
    return [
      { id: 'anthropic', name: 'Anthropic', configured: true },
      { id: 'openai', name: 'OpenAI', configured: false },
    ];
  }
  mcpStatus(): Promise<never> {
    throw new Error('mcpStatus is not implemented yet (Task 6.4)');
  }
}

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
  return { stdout, stdin, frame };
}

const send = async (stdin: FakeStdin, text: string) => {
  stdin.write(text);
  await tick(40);
  stdin.write('\r');
  await tick(80);
};

describe('wired commands dispatch', () => {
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
      setReasoning: vi.fn(),
      openSetup: vi.fn(),
      openRewind: vi.fn(),
      openSettings: vi.fn(),
      showInfo: vi.fn(),
      snapshot: () => ({ cwd: '/w', agent: 'build', mode: 'default', reasoning: 'low' }),
      client: new ConfiguredClient().asCore(),
      newSession: vi.fn(async () => undefined),
      exit: vi.fn(),
    };
    const run = (line: string) => runSlashCommand(line, c, BUILTIN_COMMANDS);
    return { c, notes, run };
  }

  it('every [S11] §4 "wire now" command runs a handler, not a placeholder note', async () => {
    const wired = ['help', 'new', 'model', 'agent', 'think', 'cost', 'status', 'permissions', 'theme', 'keys'];
    for (const name of [...wired, 'login', 'logout', 'quit']) {
      expect(BUILTIN_COMMANDS.find((c) => c.name === name)?.run, name).toBeDefined();
    }
    const { c, run } = ctx();
    await run('/model');
    expect(c.openModelPicker).toHaveBeenCalled();
    await run('/model openai/gpt-5');
    expect(c.setModel).toHaveBeenCalledWith('openai/gpt-5');
    await run('/new');
    expect(c.newSession).toHaveBeenCalled();
    await run('/login anthropic');
    expect(c.openLogin).toHaveBeenCalledWith('login', 'anthropic');
    await run('/logout');
    expect(c.openLogin).toHaveBeenCalledWith('logout', undefined);
    await run('/quit');
    expect(c.exit).toHaveBeenCalled();
    for (const cmd of ['/help', '/?', '/keys', '/cost', '/status', '/permissions']) await run(cmd);
    expect(vi.mocked(c.showInfo).mock.calls.map(([title]) => title)).toEqual([
      'Commands:',
      'Commands:',
      'Keys:',
      'Cost',
      'Status',
      'Permissions',
    ]);
  });

  it('/think sets, shows and validates the effort', async () => {
    const { c, notes, run } = ctx();
    await run('/think HIGH');
    expect(c.setReasoning).toHaveBeenCalledWith('high');
    expect(notes.at(-1)?.[0]).toContain('Reasoning effort: high');
    await run('/think');
    expect(notes.at(-1)?.[0]).toContain('Reasoning effort: low.');
    await run('/think max');
    expect(notes.at(-1)).toEqual(['"max" is not an effort. Use /think off, low, medium or high.', 'error']);
  });

  it('/status and /permissions read core; MCP not implemented yet is said, not thrown', async () => {
    const { c, run } = ctx();
    await run('/status');
    const status = vi.mocked(c.showInfo).mock.calls[0]?.[1] ?? '';
    expect(status).toMatch(/providers\s+Anthropic\n/);
    expect(status).toMatch(/reasoning\s+low/);
    expect(status).toMatch(/MCP servers\s+arrive in Task 6.4/);
    await run('/permissions');
    const perms = vi.mocked(c.showInfo).mock.calls[1]?.[1] ?? '';
    expect(perms).toContain('Mode: default');
    expect(perms).toMatch(/git push \*\s+ask/);
    expect(perms).toMatch(/webfetch\s+deny/);
  });
});

describe('/help dialog and ?', () => {
  it('? on an empty input opens help with commands and keys; esc closes it', async () => {
    const client = new FakeClient();
    const { stdin, frame } = mount(client);
    await tick();
    stdin.write('?');
    await tick(80);
    expect(frame()).toContain('Commands:');
    expect(frame()).toContain('/model [provider/model]');
    expect(frame()).toContain('esc close · ↑↓ scroll');
    // Long help scrolls.
    expect(frame()).toMatch(/1–\d+ \/ \d+/);
    stdin.write('\u001b');
    await tick(80);
    expect(frame()).toContain('Ask anything');
    expect(keysText()).toContain('ctrl+r');
  });

  it('? inside text is just a character', async () => {
    const client = new FakeClient();
    const { stdin, frame } = mount(client);
    await tick();
    stdin.write('why?');
    await tick(60);
    expect(frame()).toContain('why?');
    expect(frame()).not.toContain('Commands:');
  });
});

describe('/cost dialog', () => {
  const report = {
    session: usage(0.42, 12_000, 3_000),
    today: usage(1.5, 50_000, 9_000),
    month: usage(12.34, 900_000, 120_000, ['local/llama']),
    byModel: { 'anthropic/claude-x': usage(10), 'openai/gpt-5': usage(2.34) },
  };

  it('session, today and month, then this month per model', () => {
    const text = costText(report);
    expect(text).toMatch(/Session\s+\$0\.42\s+12k in\s+3k out/);
    expect(text).toMatch(/Today\s+\$1\.50/);
    expect(text).toMatch(/This month\s+\$12\.34.*no price for local\/llama/);
    expect(text.indexOf('anthropic/claude-x')).toBeLessThan(text.indexOf('openai/gpt-5'));
  });

  it('/cost asks the host for the current session', async () => {
    const costReport = vi.fn(async () => report);
    const host: HostInfo = { version: '0.4.0', costReport };
    const client = new FakeClient();
    const { stdin, frame } = mount(client, { host });
    await tick();
    await send(stdin, '/cost');
    expect(costReport).toHaveBeenCalledWith(undefined);
    expect(frame()).toContain('Cost');
    expect(frame()).toMatch(/This month\s+\$12\.34/);
  });
});

describe('/think reaches core', () => {
  it('the effort goes with every later prompt', async () => {
    const client = new FakeClient();
    const { stdin } = mount(client);
    await tick();
    await send(stdin, '/think high');
    await send(stdin, 'hello');
    expect(client.called('prompt')[0]?.[1]).toMatchObject({ reasoning: 'high' });
  });
});
