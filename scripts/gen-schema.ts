/**
 * `bun run gen:schema` ([S10] intro, [SAG] rule 4): writes the config JSON Schema and the generated
 * configuration reference from the Zod schema in packages/core/src/config/schema.ts, and the theme
 * file schema from packages/tui/src/theme/tokens.ts ([S04] S7.2 AC3).
 *   bun scripts/gen-schema.ts          write schema/config.json, schema/theme.json, docs/user/configuration.md
 *   bun scripts/gen-schema.ts --check  exit 1 if either file is out of date
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { configJsonSchema, configReferenceMarkdown } from '../packages/core/src/config/json-schema.js';
import { themeJsonSchema } from '../packages/tui/src/theme/json-schema.js';

const ROOT = resolve(import.meta.dir, '..');

export const OUTPUTS: [string, () => string][] = [
  ['schema/config.json', () => `${JSON.stringify(configJsonSchema(), null, 2)}\n`],
  ['schema/theme.json', () => `${JSON.stringify(themeJsonSchema(), null, 2)}\n`],
  ['docs/user/configuration.md', configReferenceMarkdown],
];

if (import.meta.main) {
  const check = process.argv.includes('--check');
  let stale = 0;
  for (const [rel, make] of OUTPUTS) {
    const file = join(ROOT, rel);
    const text = make();
    const current = existsSync(file) ? readFileSync(file, 'utf8') : undefined;
    if (current === text) continue;
    if (check) {
      process.stderr.write(`${rel} is out of date: run \`bun run gen:schema\`\n`);
      stale++;
      continue;
    }
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    process.stdout.write(`wrote ${rel}\n`);
  }
  process.exit(stale > 0 ? 1 : 0);
}
