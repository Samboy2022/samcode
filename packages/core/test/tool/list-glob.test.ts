import { utimesSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createGlobTool } from '../../src/tool/glob/index.js';
import { createListTool, MAX_LIST_ENTRIES } from '../../src/tool/list/index.js';
import { toolEnv } from './ctx.js';

const files = {
  '.gitignore': 'dist/\n*.log\n',
  'src/a.ts': '',
  'src/b.test.ts': '',
  'src/deep/c.ts': '',
  'src/deep/.gitignore': 'secret.ts\n',
  'src/deep/secret.ts': '',
  'dist/out.js': '',
  'debug.log': '',
  'node_modules/x/index.js': '',
  'vendor/v.php': '',
  'README.md': '',
};

describe('list — S4.1 AC3 (.gitignore + ignore)', () => {
  it('tree with folders first-class, ignoring .gitignore (nested too), node_modules, vendor, .git', async () => {
    const env = toolEnv(files);
    env.project.write('.git/HEAD', 'ref');
    const r = await createListTool().execute({}, env.ctx);
    expect(r.output).toBe(
      [
        './',
        '  .gitignore',
        '  README.md',
        '  src/',
        '    a.ts',
        '    b.test.ts',
        '    deep/',
        '      .gitignore',
        '      c.ts',
      ].join('\n'),
    );
  });

  it('config ignore and per-call ignore globs; subfolder; limit', async () => {
    const env = toolEnv(files);
    const r = await createListTool({ ignore: ['**/deep/**'] }).execute(
      { path: 'src', ignore: ['**/*.test.ts'] },
      env.ctx,
    );
    expect(r.output).toBe('src/\n  a.ts');
    for (let i = 0; i < MAX_LIST_ENTRIES + 5; i++) env.project.write(`many/f${String(i).padStart(3, '0')}.txt`, '');
    const big = await createListTool().execute({ path: 'many' }, env.ctx);
    expect(big.output.split('\n')).toHaveLength(MAX_LIST_ENTRIES + 2);
    expect(big.output.endsWith('(Stopped at 500 entries. List a subfolder or use glob to narrow it down.)')).toBe(true);
    expect((await createListTool().execute({ path: 'README.md' }, env.ctx)).isError).toBe(true);
  });
});

describe('glob — S4.1 AC3', () => {
  it('newest first, ignore-aware, bare patterns match at any depth', async () => {
    const env = toolEnv(files);
    const t = (rel: string, s: number) => utimesSync(env.project.path(rel), s, s);
    t('src/a.ts', 1000);
    t('src/deep/c.ts', 3000);
    t('src/b.test.ts', 2000);
    const glob = createGlobTool();
    expect((await glob.execute({ pattern: '*.ts' }, env.ctx)).output).toBe('src/deep/c.ts\nsrc/b.test.ts\nsrc/a.ts');
    expect((await glob.execute({ pattern: 'src/*.ts' }, env.ctx)).output).toBe('src/b.test.ts\nsrc/a.ts');
    expect((await glob.execute({ pattern: '**/*.js' }, env.ctx)).output).toBe('No files match **/*.js.');
    expect((await glob.execute({ pattern: '*.ts', path: 'src/deep' }, env.ctx)).output).toBe('src/deep/c.ts');
  });

  it('caps at 200 results', async () => {
    const env = toolEnv();
    for (let i = 0; i < 205; i++) env.project.write(`f/${i}.md`, '');
    const out = (await createGlobTool().execute({ pattern: '*.md' }, env.ctx)).output.split('\n');
    expect(out).toHaveLength(201);
    expect(out.at(-1)).toBe('(205 files match; showing the 200 most recently modified. Use a narrower pattern.)');
  });
});
