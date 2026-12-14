import { defineConfig } from 'vitest/config';

/** End-to-end tests: the real `samcode` process, mock model only ([S15] §2). `bun run test:e2e`. */
export default defineConfig({
  test: {
    include: ['packages/*/e2e/**/*.e2e.ts'],
    environment: 'node',
    testTimeout: 60_000,
  },
});
