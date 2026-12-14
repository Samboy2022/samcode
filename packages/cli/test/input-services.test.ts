import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createInputServices } from '../src/input-services.js';
import { createModelPrefsStore } from '../src/model-prefs.js';

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'samcode-input-'));
  const project = join(root, 'proj');
  const state = join(root, 'state');
  mkdirSync(join(project, 'src'), { recursive: true });
  mkdirSync(join(project, 'dist'), { recursive: true });
  mkdirSync(join(project, 'node_modules', 'x'), { recursive: true });
  writeFileSync(join(project, '.gitignore'), 'dist/\n');
  writeFileSync(join(project, 'src', 'app.ts'), 'x');
  writeFileSync(join(project, 'dist', 'app.js'), 'x');
  writeFileSync(join(project, 'node_modules', 'x', 'i.js'), 'x');
  writeFileSync(join(project, 'secret.env'), 'x');
  writeFileSync(join(project, 'shot.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const services = createInputServices({
    projectDir: project,
    stateDir: state,
    configDir: join(root, 'cfg'),
    config: { ignore: ['*.env'] } as never,
  });
  return { root, project, state, services };
}

describe('input services for the TUI', () => {
  it('history persists as JSON lines and loads oldest first', async () => {
    const { services, state } = setup();
    expect(await services.history?.load()).toEqual([]);
    await services.history?.append('first');
    await services.history?.append('multi\nline');
    expect(await services.history?.load()).toEqual(['first', 'multi\nline']);
    expect(readFileSync(join(state, 'input-history.jsonl'), 'utf8').split('\n').filter(Boolean)).toHaveLength(2);
  });

  it('lists project files without .gitignore, node_modules or config-ignored files', async () => {
    const { services } = setup();
    const files = await services.listFiles?.();
    expect(files?.sort()).toEqual(['.gitignore', 'shot.png', 'src/app.ts']);
  });

  it('reads images relative to the project; other files are not images', async () => {
    const { services } = setup();
    expect(await services.readImage?.('shot.png')).toEqual({ data: 'iVBORw==', mime: 'image/png' });
    expect(await services.readImage?.('src/app.ts')).toBeUndefined();
    expect(await services.readImage?.('missing.png')).toBeUndefined();
  });

  it('runs !commands in the project and refuses hard-denied ones', async () => {
    const { services } = setup();
    const refused = await services.runShell?.('rm -rf /', new AbortController().signal);
    expect(refused?.refused).toMatch(/hard-deny/);
    if (process.platform !== 'win32') {
      const r = await services.runShell?.('ls src', new AbortController().signal);
      expect(r).toMatchObject({ exitCode: 0, output: 'app.ts' });
    }
  });

  it('model prefs round-trip; a broken file means none', async () => {
    const { state } = setup();
    const store = createModelPrefsStore(state);
    expect(await store.load()).toEqual({ favourites: [], recent: [] });
    await store.save({ favourites: ['a/b'], recent: ['c/d'] } as never);
    expect(await store.load()).toEqual({ favourites: ['a/b'], recent: ['c/d'] });
    writeFileSync(join(state, 'model-prefs.json'), '{nope');
    expect(await store.load()).toEqual({ favourites: [], recent: [] });
  });
});
