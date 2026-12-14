import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { migrateLegacyConfig } from '../../src/config/migrate.js';

/** A temp home with the prototype's `~/.samcode/config.json` (never the real one). */
function home(legacy?: string) {
  const root = mkdtempSync(join(tmpdir(), 'samcode-migrate-'));
  const configDir = join(root, '.config', 'samcode');
  if (legacy !== undefined) {
    mkdirSync(join(root, '.samcode'), { recursive: true });
    writeFileSync(join(root, '.samcode', 'config.json'), legacy);
  }
  return { home: root, configDir };
}

describe('legacy ~/.samcode/config.json migration (D7)', () => {
  it('nothing to do without the old file', () => {
    expect(migrateLegacyConfig(home())).toEqual({ migrated: false });
  });

  it('model:OpenRouter → "openrouter/<id>" when OPENROUTER_API_KEY is set; old file renamed to .bak', () => {
    const h = home(
      JSON.stringify({ 'model:OpenRouter': 'deepseek/deepseek-v4-flash', 'model:Anthropic': 'claude-haiku-5-5' }),
    );
    const r = migrateLegacyConfig({ ...h, env: { OPENROUTER_API_KEY: 'k' } });
    expect(r).toMatchObject({ migrated: true, model: 'openrouter/deepseek/deepseek-v4-flash' });
    const text = readFileSync(join(h.configDir, 'config.jsonc'), 'utf8');
    expect(JSON.parse(text)).toMatchObject({ model: 'openrouter/deepseek/deepseek-v4-flash' });
    expect(existsSync(join(h.home, '.samcode', 'config.json'))).toBe(false);
    expect(existsSync(join(h.home, '.samcode', 'config.json.bak'))).toBe(true);
    expect(migrateLegacyConfig(h)).toEqual({ migrated: false }); // one time only
  });

  it('without an OpenRouter key the Anthropic choice wins, as in the prototype', () => {
    const h = home(JSON.stringify({ 'model:OpenRouter': 'x/y', 'model:Anthropic': 'claude-haiku-5-5' }));
    expect(migrateLegacyConfig({ ...h, env: {} })).toMatchObject({ model: 'anthropic/claude-haiku-5-5' });
  });

  it('an existing model in the new config is kept; comments survive', () => {
    const h = home(JSON.stringify({ 'model:Anthropic': 'claude-haiku-5-5' }));
    mkdirSync(h.configDir, { recursive: true });
    writeFileSync(join(h.configDir, 'config.jsonc'), '{\n  // mine\n  "model": "openai/gpt-5"\n}\n');
    const r = migrateLegacyConfig({ ...h, env: {} });
    expect(r).toMatchObject({ migrated: true });
    expect(r).not.toHaveProperty('model');
    expect(readFileSync(join(h.configDir, 'config.jsonc'), 'utf8')).toBe(
      '{\n  // mine\n  "model": "openai/gpt-5"\n}\n',
    );
  });

  it('a broken old file is only backed up; a broken new config postpones the migration', () => {
    const h = home('{not json');
    expect(migrateLegacyConfig({ ...h, env: {} })).toMatchObject({ migrated: true });
    expect(existsSync(join(h.configDir, 'config.jsonc'))).toBe(false);

    const h2 = home(JSON.stringify({ 'model:Anthropic': 'claude-haiku-5-5' }));
    mkdirSync(h2.configDir, { recursive: true });
    writeFileSync(join(h2.configDir, 'config.jsonc'), '{ broken');
    expect(migrateLegacyConfig({ ...h2, env: {} })).toEqual({ migrated: false });
    expect(existsSync(join(h2.home, '.samcode', 'config.json'))).toBe(true);
  });
});
