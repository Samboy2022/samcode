import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { editorCommand, maskConfigSecrets } from '../../src/commands/config.js';
import { runCli, tempHome } from '../helpers.js';

function userFile(configDir: string, text: string): void {
  mkdirSync(configDir, { recursive: true });
  writeFileSync(join(configDir, 'config.jsonc'), text);
}

describe('samcode config (S7.3 AC3)', () => {
  it('set writes the user config (comments kept); get reads the merged value', async () => {
    const { ctx, configDir } = tempHome();
    userFile(configDir, '{\n  // my settings\n  "theme": "nord"\n}\n');
    const set = await runCli(ctx, 'config', 'set', 'ui.diffStyle', 'split');
    expect(set).toMatchObject({ code: 0, out: `Set ui.diffStyle in ${join(configDir, 'config.jsonc')}\n` });
    expect(readFileSync(join(configDir, 'config.jsonc'), 'utf8')).toContain('// my settings');

    expect((await runCli(ctx, 'config', 'get', 'ui.diffStyle')).out).toBe('split\n');
    expect((await runCli(ctx, 'config', 'get', 'theme')).out).toBe('nord\n');
    expect((await runCli(ctx, 'config', 'get', 'maxSteps')).out).toBe('100\n'); // default layer
    await runCli(ctx, 'config', 'set', 'maxSteps', '25');
    expect((await runCli(ctx, 'config', 'get', 'maxSteps')).out).toBe('25\n');
    const all = JSON.parse((await runCli(ctx, 'config', 'get')).out);
    expect(all).toMatchObject({ theme: 'nord', maxSteps: 25, ui: { diffStyle: 'split' } });
  });

  it('--scope project / local write the project files; get --scope reads only that file', async () => {
    const { ctx } = tempHome();
    expect((await runCli(ctx, 'config', 'set', 'model', 'openai/gpt-5', '--scope', 'project')).code).toBe(0);
    expect(existsSync(join(ctx.cwd, '.samcode', 'config.jsonc'))).toBe(true);
    await runCli(ctx, 'config', 'set', 'permission.edit', 'allow', '--scope', 'local');
    expect(readFileSync(join(ctx.cwd, '.gitignore'), 'utf8')).toContain('.samcode/config.local.jsonc');
    expect((await runCli(ctx, 'config', 'get', 'model', '--scope', 'project')).out).toBe('openai/gpt-5\n');
    const missing = await runCli(ctx, 'config', 'get', 'model', '--scope', 'user');
    expect(missing.code).toBe(1);
    expect(missing.err).toContain('model is not set in the user config.\n');
  });

  it('an invalid value is refused with the file, line and key; nothing is written', async () => {
    const { ctx, configDir } = tempHome();
    const r = await runCli(ctx, 'config', 'set', 'ui.diffStyle', 'sideways');
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/config\.jsonc:\d+: ui\.diffStyle: /);
    expect(existsSync(join(configDir, 'config.jsonc'))).toBe(false);
  });

  it('path prints the scope file, or every config file with its status', async () => {
    const { ctx, configDir } = tempHome();
    expect((await runCli(ctx, 'config', 'path', '--scope', 'user')).out).toBe(`${join(configDir, 'config.jsonc')}\n`);
    expect((await runCli(ctx, 'config', 'path', '--scope', 'local')).out).toBe(
      `${join(ctx.cwd, '.samcode', 'config.local.jsonc')}\n`,
    );
    const all = (await runCli(ctx, 'config', 'path')).out;
    expect(all).toContain(`projectLocal ${join(ctx.cwd, '.samcode', 'config.local.jsonc')}  (not found)`);
    expect(all).toContain(`user         ${join(configDir, 'config.jsonc')}  (not found)`);
  });

  it('get masks credentials ([SAG] rule 7)', async () => {
    const { ctx, configDir } = tempHome({ GW_KEY: 'sk-secret-value-123' });
    userFile(
      configDir,
      JSON.stringify({
        provider: {
          gw: {
            type: 'openai-compatible',
            baseURL: 'https://gw.example/v1',
            apiKey: '{env:GW_KEY}',
            headers: { 'X-Team': 't1' },
          },
        },
        keybinds: { 'model.picker': 'ctrl+m' },
      }),
    );
    const all = (await runCli(ctx, 'config', 'get')).out;
    expect(all).not.toContain('sk-secret');
    expect(all).not.toContain('t1');
    expect(all).toContain('ctrl+m');
    expect((await runCli(ctx, 'config', 'get', 'provider.gw.apiKey')).out).toBe('[REDACTED]\n');
    expect(maskConfigSecrets({ mcp: { x: { env: { TOKEN: 'abc' } } } })).toEqual({
      mcp: { x: { env: { TOKEN: '[REDACTED]' } } },
    });
  });

  it('edit opens the editor on the scope file (created if missing) and validates it afterwards', async () => {
    const { ctx, configDir } = tempHome();
    const opened: string[] = [];
    const good = await runCli(
      {
        ...ctx,
        openEditor: async (f) => {
          opened.push(f);
          return 0;
        },
      },
      'config',
      'edit',
    );
    expect(good.code).toBe(0);
    expect(opened).toEqual([join(configDir, 'config.jsonc')]);
    expect(readFileSync(opened[0] ?? '', 'utf8')).toContain('"$schema"');

    const broken = await runCli(
      {
        ...ctx,
        openEditor: async (f) => {
          writeFileSync(f, '{ "maxSteps": 0 }');
          return 0;
        },
      },
      'config',
      'edit',
    );
    expect(broken.code).toBe(1);
    expect(broken.err).toMatch(/config\.jsonc:1: maxSteps: /);
    expect(editorCommand({ EDITOR: 'nano' })).toBe('nano');
    expect(editorCommand({ VISUAL: 'code --wait', EDITOR: 'nano' })).toBe('code --wait');
    expect(editorCommand({}, 'win32')).toBe('notepad');
  });

  it('managed keys cannot be set', async () => {
    const { ctx } = tempHome();
    // The managed layer reads a fixed system path; covered with a temp file in core's ConfigService tests.
    expect((await runCli(ctx, 'config', 'set', 'not a key!', '1')).err).toMatch(/is not a config key/);
  });
});

describe('prototype config migration on startup (D7)', () => {
  it('moves ~/.samcode/config.json into the user config once, with a note', async () => {
    const { ctx, configDir } = tempHome();
    const home = join(ctx.cwd, 'home');
    mkdirSync(join(home, '.samcode'), { recursive: true });
    writeFileSync(
      join(home, '.samcode', 'config.json'),
      JSON.stringify({ 'model:OpenRouter': 'deepseek/deepseek-v4-flash' }),
    );
    const r = await runCli({ ...ctx, home, env: { ...ctx.env, OPENROUTER_API_KEY: 'k' } }, 'config', 'get', 'model');
    expect(r.out).toBe('openrouter/deepseek/deepseek-v4-flash\n');
    expect(r.err).toMatch(
      /^note: moved the old ~\/\.samcode\/config\.json \(model openrouter\/deepseek\/deepseek-v4-flash → /,
    );
    expect(existsSync(join(configDir, 'config.jsonc'))).toBe(true);
    expect(existsSync(join(home, '.samcode', 'config.json.bak'))).toBe(true);
  });

  it('is skipped when the config dir is overridden and no home is given (dev runs, tests)', async () => {
    const { ctx } = tempHome();
    const r = await runCli(ctx, 'config', 'get', 'theme');
    expect(r).toMatchObject({ code: 0, out: 'system\n', err: '' });
  });
});
