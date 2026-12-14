import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadUserConfig, parseConfig } from '../../src/config/loader.js';
import { substitute } from '../../src/config/substitute.js';
import { SamCodeError } from '../../src/util/errors.js';

function thrown(fn: () => unknown): SamCodeError {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(SamCodeError);
    return err as SamCodeError;
  }
  throw new Error('expected a throw');
}

describe('substitute ({env:} / {file:})', () => {
  const files: Record<string, string> = { '/cfg/key.txt': 'file-secret\n', '/home/u/.k': 'home-secret' };
  const ctx = {
    baseDir: '/cfg',
    home: '/home/u',
    env: { A: 'alpha' },
    readFile: (p: string) => {
      const v = files[p.replaceAll('\\', '/').replace(/^[A-Z]:/, '')];
      if (v === undefined) throw new Error('ENOENT');
      return v;
    },
  };

  it('replaces env and file references anywhere in strings, deep in objects and arrays', () => {
    const { value, warnings } = substitute(
      { a: 'x-{env:A}-y', list: ['{file:key.txt}', '{file:~/.k}'], n: 3, nested: { b: '{env: A }' } },
      ctx,
    );
    expect(value).toEqual({ a: 'x-alpha-y', list: ['file-secret', 'home-secret'], n: 3, nested: { b: 'alpha' } });
    expect(warnings).toEqual([]);
  });

  it('missing env var or file → empty string and a warning without values', () => {
    const { value, warnings } = substitute({ a: '{env:NOPE}', b: '{file:missing.txt}' }, ctx);
    expect(value).toEqual({ a: '', b: '' });
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toBe('Environment variable NOPE is not set ({env:NOPE}).');
    expect(warnings[1]).toMatch(/^Cannot read file .*missing\.txt \(\{file:missing\.txt\}\)\.$/);
  });
});

describe('parseConfig', () => {
  it('accepts JSONC with comments and trailing commas, keeps unknown keys', () => {
    const { config } = parseConfig(
      '{\n // c\n "model": "anthropic/claude-sonnet-5-5",\n "theme": "dark",\n}',
      '/x/c.jsonc',
    );
    expect(config).toEqual({ model: 'anthropic/claude-sonnet-5-5', theme: 'dark' });
  });

  it('syntax error → CONFIG_INVALID with file and line', () => {
    const err = thrown(() => parseConfig('{\n"model": "a/b"\n"x": 1}', '/x/c.jsonc'));
    expect(err.code).toBe('CONFIG_INVALID');
    expect(err.message).toBe('/x/c.jsonc:3: CommaExpected');
  });

  it('schema error → CONFIG_INVALID with the key path', () => {
    const err = thrown(() => parseConfig('{"provider": {"gw": {"type": "openai-compatible"}}}', '/x/c.jsonc'));
    expect(err.message).toBe('/x/c.jsonc:1: provider.gw.baseURL: an openai-compatible provider needs a baseURL');
    expect(thrown(() => parseConfig('{"model": "nope"}', '/x/c.jsonc')).message).toMatch(/^\/x\/c\.jsonc:1: model: /);
  });

  it('loadUserConfig: missing file is an empty config; config.jsonc is read', () => {
    const dir = mkdtempSync(join(tmpdir(), 'samcode-cfg-'));
    expect(loadUserConfig(dir)).toEqual({ config: {}, warnings: [] });
    writeFileSync(join(dir, 'config.jsonc'), '{ "maxSteps": 7 }');
    expect(loadUserConfig(dir)).toEqual({ config: { maxSteps: 7 }, path: join(dir, 'config.jsonc'), warnings: [] });
  });
});
