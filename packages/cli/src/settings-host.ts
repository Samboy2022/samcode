/** What `/settings` reads from the host ([S10] §5–§6): the file per scope, each file's keys, managed keys, trust. */
import type { ConfigScope, ConfigService, CoreAPI, TrustStore } from '@samcode-code/core';
import type { SettingsHost } from '@samcode-code/tui';

const LAYER: Record<ConfigScope, string> = { user: 'user', project: 'project', local: 'projectLocal' };

export function createSettingsHost(o: {
  configService: Pick<ConfigService, 'fileFor' | 'layers' | 'lockedKeys' | 'projectDir'>;
  trust: Pick<TrustStore, 'list'>;
  client: Pick<CoreAPI, 'revokeTrust'>;
}): SettingsHost {
  const scopes: ConfigScope[] = o.configService.projectDir !== undefined ? ['user', 'project', 'local'] : ['user'];
  return {
    scopes: scopes.map((scope) => ({ scope, file: o.configService.fileFor(scope) })),
    // The file as written (`raw`): an untrusted project's file still shows what it says.
    read: (scope) =>
      (o.configService.layers().find((l) => l.name === LAYER[scope])?.raw ?? {}) as Record<string, unknown>,
    locked: () => o.configService.lockedKeys(),
    trustedFolders: () => o.trust.list().map(({ path, trusted, decidedAt }) => ({ path, trusted, decidedAt })),
    revokeTrust: async (folder) => {
      await o.client.revokeTrust(folder);
    },
  };
}
