import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrepTool, MAX_GREP_LINES } from '../../src/tool/grep/index.js';
import { locateRipgrep, resetRipgrepCache } from '../../src/util/ripgrep.js';
import { tempProject } from '../fixtures.js';
import { toolEnv } from './ctx.js';

const files = {
  '.gitignore': 'build/\n',
  'src/user.ts': 'export class User {\n  name = "sam";\n}\n// TODO: email\n',
  'src/order.ts': 'import { User } from "./user";\nexport const owner = new User();\n',
  'src/util.py': 'def user():\n    return "User"\n',
  'build/user.js': 'class User {}\n',
  'node_modules/m/user.ts': 'User',
};

const rgPath = spawnSync('rg', ['--version']).status === 0 ? 'rg' : undefined;
const engines: [string, false | string | undefined][] = [
  ['js', false],
  ['ripgrep', rgPath],
];

afterEach(() => resetRipgrepCache());

describe.each(engines)('grep (%s) — S4.1 AC2', (_name, engine) => {
  const skip = engine === undefined;
  const grep = () => createGrepTool({ ripgrep: engine === undefined ? false : engine });

  it.skipIf(skip)('files / content / count modes, ignore-aware', async () => {
    const env = toolEnv(files);
    const g = grep();
    expect((await g.execute({ pattern: 'User' }, env.ctx)).output).toBe('src/order.ts\nsrc/user.ts\nsrc/util.py');
    expect((await g.execute({ pattern: 'User', output_mode: 'count' }, env.ctx)).output).toBe(
      'src/order.ts:2\nsrc/user.ts:1\nsrc/util.py:1',
    );
    expect((await g.execute({ pattern: 'class \\w+', output_mode: 'content' }, env.ctx)).output).toBe(
      'src/user.ts:1:export class User {',
    );
    expect(
      (await g.execute({ pattern: 'todo', '-i': true, output_mode: 'content', '-n': false }, env.ctx)).output,
    ).toBe('src/user.ts:// TODO: email');
    expect((await g.execute({ pattern: 'name', output_mode: 'content', context: 1 }, env.ctx)).output).toBe(
      'src/user.ts-1-export class User {\nsrc/user.ts:2:  name = "sam";\nsrc/user.ts-3-}',
    );
  });

  it.skipIf(skip)('glob, type and path filters; no matches; bad regex', async () => {
    const env = toolEnv(files);
    const g = grep();
    expect((await g.execute({ pattern: 'User', glob: '*.py' }, env.ctx)).output).toBe('src/util.py');
    expect((await g.execute({ pattern: 'User', type: 'ts' }, env.ctx)).output).toBe('src/order.ts\nsrc/user.ts');
    expect((await g.execute({ pattern: 'User', path: 'src/user.ts', output_mode: 'count' }, env.ctx)).output).toBe(
      'src/user.ts:1',
    );
    expect((await g.execute({ pattern: 'nothing-here' }, env.ctx)).output).toBe('No matches for nothing-here.');
    const bad = await g.execute({ pattern: '(unclosed' }, env.ctx);
    expect(bad.isError).toBe(true);
    expect(bad.output).toMatch(/^Invalid pattern: /);
  });

  it.skipIf(skip)(`results cut at ${MAX_GREP_LINES} lines`, async () => {
    const env = toolEnv({ 'many.txt': Array.from({ length: 300 }, (_, i) => `hit ${i}`).join('\n') });
    const out = (await grep().execute({ pattern: 'hit', output_mode: 'content' }, env.ctx)).output.split('\n');
    expect(out).toHaveLength(MAX_GREP_LINES + 1);
    expect(out.at(-1)).toMatch(/^\(Results cut at 200 lines/);
  });
});

describe('ripgrep locator', () => {
  it('prefers SAMCODE_RIPGREP_PATH, then PATH, then the cache', async () => {
    const p = tempProject();
    const rgName = process.platform === 'win32' ? 'rg.exe' : 'rg';
    const fake = p.path(`bin/${rgName}`);
    p.write(`bin/${rgName}`, '#!/bin/sh\n');
    chmodSync(fake, 0o755);
    expect(await locateRipgrep({ env: { SAMCODE_RIPGREP_PATH: fake, PATH: '' } })).toBe(fake);
    resetRipgrepCache();
    expect(await locateRipgrep({ env: { PATH: p.path('bin') } })).toBe(fake);
    resetRipgrepCache();
    expect(await locateRipgrep({ env: { PATH: '' }, cacheDir: p.path('cache'), download: false })).toBeUndefined();
  });

  it.skipIf(process.platform === 'win32')('downloads on first use, checks the SHA-256, caches the binary', async () => {
    const p = tempProject();
    mkdirSync(p.path('pkg/ripgrep-x'), { recursive: true });
    writeFileSync(p.path('pkg/ripgrep-x/rg'), '#!/bin/sh\necho fake-rg\n');
    execFileSync('tar', ['-czf', p.path('rg.tar.gz'), '-C', p.path('pkg'), 'ripgrep-x']);
    const archive = readFileSync(p.path('rg.tar.gz'));
    const { createHash } = await import('node:crypto');
    const sha256 = createHash('sha256').update(archive).digest('hex');
    const key = `${process.platform}-${process.arch}`;
    const fetch = vi.fn(async () => new Response(archive)) as unknown as typeof globalThis.fetch;
    const cacheDir = p.path('cache/ripgrep');
    const found = await locateRipgrep({
      env: { PATH: '' },
      cacheDir,
      fetch,
      assets: { [key]: { file: 'x.tar.gz', sha256 } },
      baseUrl: 'https://example.invalid',
    });
    expect(found).toBe(join(cacheDir, 'rg'));
    expect(execFileSync(found as string, { encoding: 'utf8' })).toBe('fake-rg\n');
    expect((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]).toBe(
      'https://example.invalid/ripgrep-14.1.1-x.tar.gz',
    );

    resetRipgrepCache();
    const warn = vi.fn();
    const other = p.path('cache2');
    const bad = await locateRipgrep({
      env: { PATH: '' },
      cacheDir: other,
      fetch,
      assets: { [key]: { file: 'x.tar.gz', sha256: '0'.repeat(64) } },
      onWarning: warn,
    });
    expect(bad).toBeUndefined();
    expect(warn.mock.calls[0]?.[0]).toMatch(/^Could not download ripgrep \(checksum mismatch/);
    expect(existsSync(join(other, 'rg'))).toBe(false);
  });
});
