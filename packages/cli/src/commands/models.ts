/** `samcode models [provider] [--refresh] [--json]` ([S11] §5, Task 2.5). */
import { InProcessCoreClient, isChatOnly, isPriceUnknown, type ModelInfo } from '@samcode-code/core';
import { type CliContext, loadCliCore } from '../core.js';

export interface ModelsOptions {
  refresh?: boolean;
  json?: boolean;
}

function price(n: number): string {
  return `$${n < 1 ? n.toFixed(3).replace(/0+$/, '').replace(/\.$/, '') : n.toFixed(2)}`;
}

function contextLabel(tokens: number): string {
  if (tokens >= 1_000_000) return `${+(tokens / 1_000_000).toFixed(1)}M`;
  return `${Math.round(tokens / 1000)}K`;
}

export function formatModelTable(models: readonly ModelInfo[]): string {
  const rows = models.map((m) => {
    const notes = [m.free ? 'free' : '', isChatOnly(m) ? 'chat only' : '', m.deprecated ? 'deprecated' : '']
      .filter(Boolean)
      .join(', ');
    const cost = m.free ? 'free' : isPriceUnknown(m) ? '—' : `${price(m.cost.input)} / ${price(m.cost.output)}`;
    return [m.ref, contextLabel(m.context), cost, notes];
  });
  const header = ['MODEL', 'CONTEXT', 'PRICE IN / OUT (per 1M)', 'NOTES'];
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] as string).length)));
  const line = (cols: string[]) =>
    cols
      .map((c, i) => c.padEnd(widths[i] as number))
      .join('  ')
      .trimEnd();
  return `${[line(header), ...rows.map(line)].join('\n')}\n`;
}

export async function modelsCommand(
  provider: string | undefined,
  opts: ModelsOptions,
  ctx: CliContext,
  out: (text: string) => void,
): Promise<number> {
  const core = loadCliCore(ctx);
  if (opts.refresh) {
    await core.catalog.load();
    const r = await core.catalog.refresh();
    if (!r.remote && !r.openrouter) ctx.warn?.('warning: could not refresh the model catalogue; showing cached data\n');
  }
  const client = new InProcessCoreClient({ registry: core.registry, catalog: core.catalog });
  const models = await client.listModels(provider);
  if (opts.json) {
    out(`${JSON.stringify(models, null, 2)}\n`);
    return 0;
  }
  if (models.length === 0) {
    out(provider ? `No models for provider "${provider}".\n` : 'No models.\n');
    return provider ? 1 : 0;
  }
  out(formatModelTable(models));
  return 0;
}
