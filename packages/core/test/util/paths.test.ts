import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { projectDataDir, projectHash, resolvePaths } from '../../src/util/paths.js';

describe('resolvePaths (S1.5 AC3)', () => {
  it('linux: XDG defaults under $HOME', () => {
    expect(resolvePaths({ platform: 'linux', env: {}, home: '/home/amina', cwd: '/w' })).toEqual({
      config: '/home/amina/.config/samcode',
      data: '/home/amina/.local/share/samcode',
      state: '/home/amina/.local/state/samcode',
      logs: '/home/amina/.local/share/samcode/logs',
      cache: '/home/amina/.local/share/samcode/cache',
    });
  });

  it('linux: honours XDG_* variables', () => {
    const p = resolvePaths({
      platform: 'linux',
      env: { XDG_CONFIG_HOME: '/x/cfg', XDG_DATA_HOME: '/x/data', XDG_STATE_HOME: '/x/state' },
      home: '/home/amina',
      cwd: '/w',
    });
    expect(p).toMatchObject({ config: '/x/cfg/samcode', data: '/x/data/samcode', state: '/x/state/samcode' });
    expect(p.logs).toBe('/x/data/samcode/logs');
  });

  it('macOS: uses the same XDG layout', () => {
    const p = resolvePaths({ platform: 'darwin', env: {}, home: '/Users/tunde', cwd: '/w' });
    expect(p.config).toBe('/Users/tunde/.config/samcode');
    expect(p.data).toBe('/Users/tunde/.local/share/samcode');
  });

  it('windows: %APPDATA% for config, %LOCALAPPDATA% for data/state/logs/cache', () => {
    const p = resolvePaths({
      platform: 'win32',
      env: { APPDATA: 'C:\\Users\\Ngozi\\AppData\\Roaming', LOCALAPPDATA: 'C:\\Users\\Ngozi\\AppData\\Local' },
      home: 'C:\\Users\\Ngozi',
      cwd: 'C:\\work',
    });
    expect(p).toEqual({
      config: 'C:\\Users\\Ngozi\\AppData\\Roaming\\samcode',
      data: 'C:\\Users\\Ngozi\\AppData\\Local\\samcode',
      state: 'C:\\Users\\Ngozi\\AppData\\Local\\samcode\\state',
      logs: 'C:\\Users\\Ngozi\\AppData\\Local\\samcode\\logs',
      cache: 'C:\\Users\\Ngozi\\AppData\\Local\\samcode\\cache',
    });
  });

  it('windows: falls back to the home folder when %APPDATA%/%LOCALAPPDATA% are missing', () => {
    const p = resolvePaths({ platform: 'win32', env: {}, home: 'C:\\Users\\Ngozi', cwd: 'C:\\work' });
    expect(p.config).toBe('C:\\Users\\Ngozi\\AppData\\Roaming\\samcode');
    expect(p.data).toBe('C:\\Users\\Ngozi\\AppData\\Local\\samcode');
  });

  it('SAMCODE_CONFIG_DIR / SAMCODE_DATA_DIR override; relative paths resolve against cwd; state follows data', () => {
    const p = resolvePaths({
      platform: 'linux',
      env: { SAMCODE_CONFIG_DIR: '/etc/samcode-test', SAMCODE_DATA_DIR: '.samcode-dev' },
      home: '/home/amina',
      cwd: '/repo',
    });
    expect(p).toEqual({
      config: '/etc/samcode-test',
      data: '/repo/.samcode-dev',
      state: '/repo/.samcode-dev/state',
      logs: '/repo/.samcode-dev/logs',
      cache: '/repo/.samcode-dev/cache',
    });
    const w = resolvePaths({
      platform: 'win32',
      env: { SAMCODE_DATA_DIR: '.samcode-dev' },
      home: 'C:\\u',
      cwd: 'C:\\repo',
    });
    expect(w.data).toBe('C:\\repo\\.samcode-dev');
  });

  it('ignores empty overrides', () => {
    const p = resolvePaths({
      platform: 'linux',
      env: { SAMCODE_DATA_DIR: ' ', XDG_DATA_HOME: '' },
      home: '/h',
      cwd: '/w',
    });
    expect(p.data).toBe('/h/.local/share/samcode');
  });
});

describe('resolvePaths with a mocked process.platform', () => {
  const original = Object.getOwnPropertyDescriptor(process, 'platform');
  afterEach(() => {
    if (original) Object.defineProperty(process, 'platform', original);
  });

  it.each([
    ['win32', '\\AppData\\Roaming\\samcode'],
    ['linux', '/.config/samcode'],
  ] as const)('reads process.platform = %s by default', (platform, suffix) => {
    Object.defineProperty(process, 'platform', { value: platform });
    const home = platform === 'win32' ? 'C:\\Users\\x' : '/home/x';
    expect(resolvePaths({ env: {}, home }).config).toBe(home + suffix);
  });
});

describe('projectHash', () => {
  it('is <slug>-<first 16 hex of sha256(absolute root)>', () => {
    const expected = createHash('sha256').update('/home/amina/Billsverse API').digest('hex').slice(0, 16);
    expect(projectHash('/home/amina/Billsverse API', { platform: 'linux' })).toBe(`billsverse-api-${expected}`);
  });

  it('is stable for equivalent paths (relative, trailing slash, ..)', () => {
    const a = projectHash('/srv/app', { platform: 'linux' });
    expect(projectHash('/srv/app/', { platform: 'linux' })).toBe(a);
    expect(projectHash('../app', { platform: 'linux', cwd: '/srv/other' })).toBe(a);
    expect(projectHash('/srv/app2', { platform: 'linux' })).not.toBe(a);
  });

  it('is case-insensitive on Windows', () => {
    expect(projectHash('C:\\Code\\MyApp', { platform: 'win32' })).toBe(
      projectHash('c:\\code\\myapp', { platform: 'win32' }),
    );
  });

  it('falls back to a "root" slug and caps slug length', () => {
    expect(projectHash('/', { platform: 'linux' })).toMatch(/^root-[0-9a-f]{16}$/);
    const long = projectHash('/x/a-very-long-project-name-that-keeps-going', { platform: 'linux' });
    expect(long.split('-').slice(0, -1).join('-').length).toBeLessThanOrEqual(24);
  });

  it('projectDataDir joins data/projects/<hash>', () => {
    const paths = resolvePaths({ platform: 'linux', env: {}, home: '/h', cwd: '/w' });
    expect(projectDataDir(paths, '/srv/app', { platform: 'linux' })).toBe(
      `/h/.local/share/samcode/projects/${projectHash('/srv/app', { platform: 'linux' })}`,
    );
  });
});
