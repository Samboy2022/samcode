/**
 * Regenerate the bundled snapshot (`src/snapshot.json`) from a models.dev-style catalogue.
 * Run at release time: `bun run --cwd packages/models gen` (or pass a URL / local file).
 * Featured models come first; the rest are sorted by ref so diffs stay readable.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { FEATURED_MODELS } from '../src/featured.js';
import { fromModelsDev } from '../src/sources.js';
import type { CatalogModel } from '../src/types.js';

const source = process.argv[2] ?? 'https://models.dev/api.json';
const out = fileURLToPath(new URL('../src/snapshot.json', import.meta.url));

const api: unknown = source.startsWith('http')
  ? await (await fetch(source, { signal: AbortSignal.timeout(60_000) })).json()
  : JSON.parse(await readFile(source, 'utf8'));

const models = fromModelsDev(api);
const featured: string[] = [...FEATURED_MODELS];
const rank = (m: CatalogModel) => {
  const i = featured.indexOf(m.ref);
  return i === -1 ? featured.length : i;
};
models.sort((a, b) => rank(a) - rank(b) || a.ref.localeCompare(b.ref));

const missing = featured.filter((ref) => !models.some((m) => m.ref === ref));
if (missing.length > 0) process.stderr.write(`warning: featured models missing upstream: ${missing.join(', ')}\n`);

// One model per line: small file, readable diffs.
await writeFile(out, `[\n${models.map((m) => JSON.stringify(m)).join(',\n')}\n]\n`);
process.stdout.write(`wrote ${models.length} models to ${out}\n`);
