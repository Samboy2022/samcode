import { describe, expect, it, vi } from 'vitest';
import { createSettingsHost } from '../src/settings-host.js';

const layers = [
  { name: 'managed', raw: { telemetry: false }, files: [] },
  { name: 'user', raw: { theme: 'nord' }, files: ['/u/config.jsonc'] },
  { name: 'project', raw: { permission: { edit: 'allow' } }, files: ['/p/samcode.jsonc'] },
  { name: 'projectLocal', raw: {}, files: [] },
];

describe('/settings host', () => {
  it('scopes with their files, each file’s own keys, managed keys and trust decisions', async () => {
    const revokeTrust = vi.fn(async () => '/p');
    const host = createSettingsHost({
      configService: {
        projectDir: '/p',
        fileFor: (s: string) =>
          ({ user: '/u/config.jsonc', project: '/p/samcode.jsonc', local: '/p/.samcode/l.jsonc' })[s],
        layers: () => layers,
        lockedKeys: () => ['telemetry'],
      } as never,
      trust: { list: () => [{ version: 1, path: '/p', trusted: true, decidedAt: '2026-12-14' }] },
      client: { revokeTrust },
    });
    expect(host.scopes.map((s) => s.scope)).toEqual(['user', 'project', 'local']);
    expect(host.read('user')).toEqual({ theme: 'nord' });
    expect(host.read('project')).toEqual({ permission: { edit: 'allow' } });
    expect(host.locked()).toEqual(['telemetry']);
    expect(host.trustedFolders()).toEqual([{ path: '/p', trusted: true, decidedAt: '2026-12-14' }]);
    await host.revokeTrust('/p');
    expect(revokeTrust).toHaveBeenCalledWith('/p');
  });

  it('outside a project only the user file can be chosen', () => {
    const host = createSettingsHost({
      configService: {
        projectDir: undefined,
        fileFor: () => '/u/config.jsonc',
        layers: () => [],
        lockedKeys: () => [],
      } as never,
      trust: { list: () => [] },
      client: { revokeTrust: async () => undefined },
    });
    expect(host.scopes).toEqual([{ scope: 'user', file: '/u/config.jsonc' }]);
  });
});
