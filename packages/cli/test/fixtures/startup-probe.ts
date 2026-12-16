/**
 * Run with Bun in a fresh process: `bun startup-probe.ts <argv…>` runs the CLI's `main()` and prints
 * the provider SDK modules that were loaded (JSON array). `--control` also imports `ai`, to prove
 * the probe can see it.
 */
import { fileURLToPath } from 'node:url';

/** This file only runs under Bun (see the test); the CLI's tsconfig has no Bun types. */
declare const Bun: { resolveSync(id: string, from: string): string };

const args = process.argv.slice(2);
const control = args[0] === '--control';
const { main } = await import('../../src/program.js');
await main(control ? args.slice(1) : args, { out: () => {}, err: () => {} }, { launchTui: async () => {} });
// `ai` is core's dependency, not the CLI's: resolve it the way core does.
if (control) await import(Bun.resolveSync('ai', fileURLToPath(new URL('../../../core/src/', import.meta.url))));
const loaded = Object.keys(require.cache).filter((k) =>
  /node_modules\/(ai|@ai-sdk\/[^/]+|@openrouter\/[^/]+)\//.test(k.replace(/\\/g, '/')),
);
process.stdout.write(JSON.stringify(loaded));
