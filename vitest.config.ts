import { defineConfig } from 'vitest/config';

const packages = ['core', 'tui', 'cli', 'sdk', 'plugin', 'models'] as const;

// Coverage gate ([S15] §4): core must keep >= 80 % lines. CI turns it on for `main` with SAMCODE_COVERAGE_GATE=1.
const gate = process.env.SAMCODE_COVERAGE_GATE === '1';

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
      thresholds: gate ? { 'packages/core/src/**': { lines: 80 } } : undefined,
    },
  },
});
