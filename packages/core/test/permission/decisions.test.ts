/**
 * Permission resolution golden table ([S15] §3, [S04] S5.1 AC1–4): (rule layers, mode, subject) →
 * decision, in `test/golden/permission/decisions.json`. Project `/proj`, home `/home/me`, built-in
 * defaults always present. Expectations are written by hand.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RulePermissionEngine } from '../../src/permission/engine.js';
import {
  builtinRules,
  type LayerName,
  type PermissionConfig,
  type PermissionMode,
  type RuleLayer,
} from '../../src/permission/rules.js';

interface Row {
  name: string;
  subject: { tool: string; value: string };
  expect: 'allow' | 'ask' | 'deny';
  layers?: Partial<Record<LayerName, PermissionConfig>>;
  mode?: PermissionMode;
  cwd?: string;
  restricted?: LayerName[];
}

const rows = JSON.parse(
  readFileSync(join(import.meta.dirname, '../golden/permission/decisions.json'), 'utf8'),
) as Row[];

export function engineFor(row: Pick<Row, 'layers' | 'mode' | 'restricted'>) {
  const layers: RuleLayer[] = [{ name: 'builtin', rules: builtinRules() }];
  for (const [name, rules] of Object.entries(row.layers ?? {})) {
    layers.push({
      name: name as LayerName,
      rules: rules as PermissionConfig,
      ...(row.restricted?.includes(name as LayerName) ? { restricted: true } : {}),
    });
  }
  return new RulePermissionEngine({
    projectDir: '/proj',
    home: '/home/me',
    configDir: '/home/me/.config/samcode',
    layers,
    mode: () => row.mode ?? 'default',
  });
}

describe.skipIf(process.platform === 'win32')('permission decision table', () => {
  for (const row of rows) {
    it(row.name, async () => {
      const d = await engineFor(row).check({
        tool: row.subject.tool,
        subject: row.subject,
        input: {},
        sessionId: 's',
        ...(row.cwd ? { cwd: row.cwd } : {}),
      });
      expect(d.decision, JSON.stringify(d)).toBe(row.expect);
    });
  }
});
