import { describe, expect, it, vi } from 'vitest';
import { main, type ProgramHooks } from '../src/program.js';
import { osName, runtimeName, samcodeVersion, versionString } from '../src/version.js';

async function run(...argv: string[]) {
  let out = '';
  let err = '';
  const launchTui = vi.fn<ProgramHooks['launchTui']>(async () => {});
  const code = await main(argv, { out: (t) => (out += t), err: (t) => (err += t) }, { launchTui });
  return { code, out, err, launchTui };
}

describe('--version (S1.2 AC1)', () => {
  it('prints x.y.z (<os>-<arch>, <runtime>)', async () => {
    for (const flag of ['--version', '-v']) {
      const r = await run(flag);
      expect(r.code).toBe(0);
      expect(r.out.trim()).toMatch(
        /^\d+\.\d+\.\d+(-[\w.]+)? \((darwin|linux|windows)-(x64|arm64), (bun|node) [\d.]+\)$/,
      );
    }
  });

  it('uses the platform names of the binary targets', () => {
    expect(osName('win32')).toBe('windows');
    expect(osName('darwin')).toBe('darwin');
    expect(osName('linux')).toBe('linux');
    expect(runtimeName()).toMatch(/^(bun|node) /);
    expect(versionString()).toContain(samcodeVersion());
  });
});

describe('--help (S1.2 AC2)', () => {
  const COMMANDS = ['run', 'serve', 'auth', 'models', 'mcp', 'config', 'sessions', 'doctor', 'upgrade', 'uninstall'];
  const ROOT_OPTIONS = [
    '-c, --continue',
    '-r, --resume [id]',
    '-m, --model <provider/model>',
    '-a, --agent <name>',
    '--yolo',
    '--plan',
    '--config <file>',
    '--attach <url>',
    '--plain',
    '--debug',
    '-v, --version',
    '-h, --help',
  ];

  it('lists every command and root option from S11 §5', async () => {
    const r = await run('--help');
    expect(r.code).toBe(0);
    for (const c of COMMANDS) expect(r.out).toMatch(new RegExp(`^\\s+${c}\\b`, 'm'));
    for (const o of ROOT_OPTIONS) expect(r.out).toContain(o);
  });

  it.each([
    ['auth', ['login', 'logout', 'list']],
    ['mcp', ['add', 'list', 'remove', 'auth']],
    ['config', ['get', 'set', 'edit', 'path']],
    ['sessions', ['list', 'export', 'delete']],
  ])('`%s --help` lists its subcommands', async (cmd, subs) => {
    const r = await run(cmd, '--help');
    expect(r.code).toBe(0);
    for (const s of subs) expect(r.out).toMatch(new RegExp(`^\\s+${s}\\b`, 'm'));
  });

  it('`run --help` lists the headless options', async () => {
    const r = await run('run', '--help');
    for (const o of [
      '--json',
      '--stream-json',
      '--max-steps',
      '--max-cost',
      '--permission-default',
      '--allow',
      '--quiet',
    ]) {
      expect(r.out).toContain(o);
    }
  });
  it('`serve --help` lists the server options', async () => {
    const r = await run('serve', '--help');
    expect(r.code).toBe(0);
    for (const o of ['--port', '--host', '--allow-remote', '--token', '--cors', '--dev']) {
      expect(r.out).toContain(o);
    }
  });
});

describe('errors (S1.2 AC3)', () => {
  it('unknown flag → helpful error, exit 1', async () => {
    const r = await run('--frobnicate');
    expect(r.code).toBe(1);
    expect(r.err).toContain("unknown option '--frobnicate'");
    expect(r.err).toContain('samcode --help');
    expect(r.launchTui).not.toHaveBeenCalled();
  });

  it('suggests the closest option', async () => {
    const r = await run('--modle', 'x');
    expect(r.code).toBe(1);
    expect(r.err).toContain('--model');
  });

  it('invalid choice → exit 1', async () => {
    const r = await run('upgrade', '--channel', 'canary');
    expect(r.code).toBe(1);
    expect(r.err).toContain('canary');
  });
});

describe('stubs and default action', () => {
  it.each([
    [['mcp', 'auth', 'github'], 'mcp auth', '9.10'],
    [['doctor'], 'doctor', '8.5'],
    [['upgrade'], 'upgrade', '8.4'],
    [['uninstall', '--keep-data'], 'uninstall', '8.4'],
    [['--attach', 'http://localhost:4096'], '--attach', '7.1'],
  ])('%j → "not implemented yet", exit 1', async (argv, feature, task) => {
    const r = await run(...argv);
    expect(r.code).toBe(1);
    expect(r.err).toBe(`samcode ${feature}: not implemented yet (coming in a later release).\n`);
    expect(task).toMatch(/^\d+\.\d+$/);
    expect(r.launchTui).not.toHaveBeenCalled();
  });

  it('no subcommand → launches the TUI with root options', async () => {
    const r = await run('-m', 'openrouter/deepseek/deepseek-v4-flash', '--debug');
    expect(r.code).toBe(0);
    expect(r.launchTui).toHaveBeenCalledWith({
      prompt: [],
      model: 'openrouter/deepseek/deepseek-v4-flash',
      debug: true,
    });
  });

  it('passes the first prompt, --yolo, --config and --plain to the TUI', async () => {
    const r = await run('fix', 'the bug', '--yolo', '--config', 'x.jsonc', '--plain');
    expect(r.code).toBe(0);
    expect(r.launchTui).toHaveBeenCalledWith({
      prompt: ['fix', 'the bug'],
      yolo: true,
      config: 'x.jsonc',
      plain: true,
    });
  });
});
