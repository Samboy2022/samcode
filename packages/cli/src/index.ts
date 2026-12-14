import { defaultContext } from './core.js';
import { main } from './program.js';

const code = await main(
  process.argv.slice(2),
  { out: (t) => process.stdout.write(t), err: (t) => process.stderr.write(t) },
  {
    launchTui: async (opts) => {
      const { startInteractive } = await import('./commands/interactive.js');
      await startInteractive(opts, { ...defaultContext(), warn: (t) => process.stderr.write(t) });
    },
  },
);
if (code !== 0) process.exit(code);
