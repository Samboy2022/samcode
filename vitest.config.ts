import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from 'vitest/config';

// Tests that fall back to process.env (e.g. the CLI's default context) must never read or write the
// real ~/.config/samcode, data folder or the prototype's ~/.samcode (D7 migration).
const isolated = mkdtempSync(join(tmpdir(), 'samcode-vitest-'));
const env = { SAMCODE_CONFIG_DIR: join(isolated, 'config'), SAMCODE_DATA_DIR: join(isolated, 'data') };

const packages = ['core', 'tui', 'cli', 'sdk', 'plugin', 'models'] as const;

// Coverage gate ([S15] §4: core >= 80 % lines) is enforced by scripts/coverage-report.ts --gate (CI, on main).

export default defineConfig({
  test: {
    projects: [
      ...packages.map((name) => ({
        test: {
          name,
          root: `packages/${name}`,
          include: ['test/**/*.test.{ts,tsx}'],
          environment: 'node',
          // Theme snapshots must keep colour codes ([S04] S7.1 AC1), and Ink's `is-in-ci` must opt
          // out via `CI=false` when GitHub Actions sets `CI=true` + `GITHUB_ACTIONS=true`.
          env: name === 'tui' ? { ...env, FORCE_COLOR: '3', CI: 'false', GITHUB_ACTIONS: '' } : env,
        },
      })),
      {
        test: {
          name: 'github-action',
          root: 'integrations/github-action',
          include: ['test/**/*.test.ts'],
          environment: 'node',
          env,
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.{ts,tsx}'],
      exclude: ['**/*.d.ts'],
      reporter: ['text-summary', 'json-summary', 'html'],
    },
  },
});
