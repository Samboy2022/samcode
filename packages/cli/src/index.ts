#!/usr/bin/env bun
import { main } from './program.js';

const code = await main(
  process.argv.slice(2),
  { out: (t) => process.stdout.write(t), err: (t) => process.stderr.write(t) },
  {
    launchTui: async (opts) => {
      // Temporary until Phase 4: the frozen prototype reads `--model` from process.argv itself.
      if (opts.model && !process.argv.includes('--model')) process.argv.push('--model', opts.model);
      await import('@samcode-code/legacy');
    },
  },
);
if (code !== 0) process.exit(code);
