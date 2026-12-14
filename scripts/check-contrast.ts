/**
 * WCAG AA contrast for every built-in theme's painted pairs ([S03] §2.1, Task 4.3).
 *   bun scripts/check-contrast.ts   prints failures; exit 1 if any
 */
import { contrastFailures } from '../packages/tui/src/theme/contrast.js';
import { BUILTIN_THEMES, resolveTheme } from '../packages/tui/src/theme/engine.js';

let failed = 0;
for (const name of BUILTIN_THEMES.keys()) {
  for (const f of contrastFailures(resolveTheme(name))) {
    failed++;
    process.stdout.write(`${name}: ${f.fg} on ${f.bg} = ${f.ratio}:1 (needs 4.5)\n`);
  }
}
process.stdout.write(failed ? `${failed} pair(s) below AA\n` : 'all painted pairs meet WCAG AA\n');
process.exit(failed ? 1 : 0);
