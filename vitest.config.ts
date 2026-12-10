import { defineConfig } from 'vitest/config';

const packages = ['core', 'tui', 'cli', 'sdk', 'plugin', 'models'] as const;

// Coverage gate ([S15] §4: core >= 80 % lines) is enforced by scripts/coverage-report.ts --gate (CI, on main).

export default defineConfig({
  test: {
    projects: packages.map((name) => ({
      test: {
        name,
        root: `packages/${name}`,
        include: ['test/**/*.test.{ts,tsx}'],
        environment: 'node',
      },
    })),
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.{ts,tsx}'],
      exclude: ['packages/legacy/**', '**/*.d.ts'],
      reporter: ['text-summary', 'json-summary', 'html'],
    },
  },
});
