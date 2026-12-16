import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { configJsonSchema, configReferenceMarkdown } from '../../src/config/json-schema.js';
import { CONFIG_DEFAULTS } from '../../src/config/layers.js';
import { ConfigSchema, KNOWN_CONFIG_KEYS } from '../../src/config/schema.js';
import { HAS_SPECS } from '../specs.js';

const repo = (rel: string) => fileURLToPath(new URL(`../../../../${rel}`, import.meta.url));

describe('gen:schema outputs ([SAG] rule 4)', () => {
  it('schema/config.json and docs/user/configuration.md match the Zod schema (run `bun run gen:schema`)', () => {
    expect(readFileSync(repo('schema/config.json'), 'utf8')).toBe(`${JSON.stringify(configJsonSchema(), null, 2)}\n`);
    expect(readFileSync(repo('docs/user/configuration.md'), 'utf8')).toBe(configReferenceMarkdown());
  });

  it.skipIf(!HAS_SPECS)('every key of the [S10] §2 example is in the schema', () => {
    const s10 = readFileSync(repo('specs/10-CONFIGURATION-AND-SETTINGS.md'), 'utf8');
    const block = s10.slice(s10.indexOf('## 2. Full schema'), s10.indexOf('## 3.'));
    const topKeys = [...block.matchAll(/^ {2}"([$\w]+)":/gm)].map((m) => m[1]);
    expect(topKeys.length).toBeGreaterThan(30);
    for (const key of topKeys) expect(KNOWN_CONFIG_KEYS.has(key ?? ''), key).toBe(true);
  });

  it('the defaults are themselves a valid config, and internal fields are not offered to editors', () => {
    expect(ConfigSchema.safeParse(CONFIG_DEFAULTS).success).toBe(true);
    const permission = (configJsonSchema().properties as Record<string, { properties?: object }>).permission;
    expect(permission?.properties).not.toHaveProperty('protectedBranches');
  });
});
