/**
 * [S04] S7.2 custom themes. AC1 the [S03] §3.1 format with `extends` and `defs`; AC2 edits apply
 * live and invalid files show errors and fall back; AC3 the JSON Schema is published.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { launchTui } from '../../src/launch.js';
import { loadCustomThemes, themeErrorText, watchThemes } from '../../src/theme/custom.js';
import { loadTheme, themeNames } from '../../src/theme/engine.js';
import { themeJsonSchema } from '../../src/theme/json-schema.js';
import { FakeClient, FakeStdin, FakeStdout, plain, tick } from '../helpers.js';

const KANO = {
  $schema: 'https://samcode.dev/schema/theme.json',
  name: 'kano-night',
  type: 'dark',
  extends: 'samcode-dark',
  defs: { sand: '#E8C07D', green: '#1FAF6B' },
  tokens: { primary: 'green', accent: 'sand', border: '#30343C' },
  syntax: { shiki: 'github-dark' },
};

const dirs: string[] = [];
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), 'samcode-themes-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('S7.2 AC1: custom theme files', () => {
  it('extends + defs resolve; missing tokens inherit; custom names join the list', () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'kano-night.json'), JSON.stringify(KANO));
    const custom = loadCustomThemes(dir);
    expect(custom.errors).toEqual([]);
    const { theme, error } = loadTheme('kano-night', { depth: 'truecolor', custom: custom.themes });
    expect(error).toBeUndefined();
    expect(theme.tokens.primary).toBe('#1FAF6B');
    expect(theme.tokens.accent).toBe('#E8C07D');
    expect(theme.tokens.border).toBe('#30343C');
    const dark = loadTheme('samcode-dark', { depth: 'truecolor' }).theme;
    expect(theme.tokens.text).toBe(dark.tokens.text);
    expect(theme.shiki).toBe('github-dark');
    expect(themeNames(custom.themes).at(-1)).toBe('kano-night');
  });

  it('bad files are reported and left out; a bad theme falls back to samcode-dark', () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'broken.json'), '{ "name": ');
    writeFileSync(join(dir, 'clash.json'), JSON.stringify({ ...KANO, name: 'nord' }));
    writeFileSync(join(dir, 'upper.json'), JSON.stringify({ ...KANO, name: 'Kano' }));
    writeFileSync(join(dir, 'typo.json'), JSON.stringify({ ...KANO, name: 'typo', tokens: { primary: 'gren' } }));
    writeFileSync(join(dir, 'notes.txt'), 'ignored');
    const custom = loadCustomThemes(dir);
    const text = themeErrorText(custom.errors) ?? '';
    expect(text).toMatch(/broken\.json: not valid JSON/);
    expect(text).toMatch(/clash\.json: "nord" is a built-in theme name/);
    expect(text).toMatch(/upper\.json: name: lower-case letters/);
    expect([...custom.themes.keys()]).toEqual(['typo']);
    const r = loadTheme('typo', { depth: 'truecolor', custom: custom.themes });
    expect(r.error?.message).toContain('tokens.primary: "gren" is not a colour or a defs name');
    expect(r.theme.name).toBe('samcode-dark');
    expect(loadCustomThemes(join(dir, 'missing')).themes.size).toBe(0);
  });
});

describe('S7.2 AC2: live reload', () => {
  it('watchThemes reports a change, also when the folder is created later', async () => {
    const root = tempDir();
    const dir = join(root, 'themes');
    let changes = 0;
    const ac = new AbortController();
    watchThemes(dir, () => changes++, ac.signal);
    mkdirSync(dir);
    await tick(300);
    writeFileSync(join(dir, 'kano-night.json'), JSON.stringify(KANO));
    await tick(400);
    expect(changes).toBeGreaterThan(0);
    ac.abort();
    const before = changes;
    writeFileSync(join(dir, 'kano-night.json'), JSON.stringify({ ...KANO, type: 'light' }));
    await tick(300);
    expect(changes).toBe(before);
  });

  it('in the running TUI: a new file shows in /theme, a broken one gives a warning', async () => {
    const dir = tempDir();
    const stdout = new FakeStdout();
    const stdin = new FakeStdin();
    const client = new FakeClient();
    void launchTui({
      client: client.asCore(),
      cwd: dir,
      project: 'demo',
      model: 'mock/m',
      config: { theme: 'samcode-dark' },
      env: { COLORTERM: 'truecolor' },
      themesDir: dir,
      patchConsole: false,
      stdin: stdin as unknown as NodeJS.ReadStream,
      stdout: stdout as unknown as NodeJS.WriteStream,
    });
    await vi.waitFor(() => expect(plain(stdout.output)).toContain('Ask anything'), { timeout: 3_000 });
    writeFileSync(join(dir, 'kano-night.json'), JSON.stringify(KANO));
    await tick(600);
    stdin.write('/theme');
    await tick(80);
    stdin.write('\r');
    await vi.waitFor(() => expect(plain(stdout.output)).toContain('Select a theme'), { timeout: 3_000 });
    stdin.write('kano');
    await vi.waitFor(() => expect(plain(stdout.output)).toContain('kano-night'), { timeout: 3_000 });
    stdin.write('\u001b');
    await tick(80);
    writeFileSync(join(dir, 'bad.json'), '{');
    await vi.waitFor(() => expect(plain(stdout.output)).toMatch(/Theme: bad\.json: not valid JSON/), {
      timeout: 3_000,
    });
    stdin.write('\u0003');
    await tick(20);
    stdin.write('\u0003');
    await tick(50);
  });
});

describe('S7.2 AC3: JSON Schema for editors', () => {
  it('schema/theme.json is generated from the theme file schema', () => {
    const schema = themeJsonSchema() as { $id: string; properties: Record<string, unknown>; required: string[] };
    expect(schema.$id).toBe('https://samcode.dev/schema/theme.json');
    expect(Object.keys(schema.properties)).toEqual(
      expect.arrayContaining(['name', 'type', 'extends', 'defs', 'tokens', 'syntax']),
    );
    expect(schema.required).toEqual(['name', 'type']);
    const published = new URL('../../../../schema/theme.json', import.meta.url);
    expect(existsSync(published)).toBe(true);
    expect(JSON.parse(readFileSync(published, 'utf8'))).toEqual(JSON.parse(JSON.stringify(schema)));
  });
});
