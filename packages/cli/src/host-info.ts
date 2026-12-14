/** What the TUI's `/status` and `/cost` read from the host ([S11] §4): version, config files, the cost ledger. */
import type { ConfigService, CostTracker } from '@samcode-code/core';
import type { HostInfo } from '@samcode-code/tui';

export function createHostInfo(o: {
  version: string;
  configService: Pick<ConfigService, 'layers'>;
  tracker: Pick<CostTracker, 'totals' | 'byModel'>;
  now?: () => Date;
}): HostInfo {
  return {
    version: o.version,
    configFiles: o.configService.layers().flatMap((l) => l.files),
    costReport: async (sessionId) => {
      const now = (o.now ?? (() => new Date()))();
      const day = now.toISOString().slice(0, 10);
      const month = day.slice(0, 7);
      return {
        // Sessions can span months; the ledger for this month holds today's part of it.
        session: sessionId ? o.tracker.totals({ sessionId, month }) : o.tracker.totals({ sessionId: '', month }),
        today: o.tracker.totals({ day }),
        month: o.tracker.totals({ month }),
        byModel: o.tracker.byModel({ month }),
      };
    },
  };
}
