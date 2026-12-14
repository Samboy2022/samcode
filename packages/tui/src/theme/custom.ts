/**
 * Custom themes ([S03] §3.1, [S04] S7.2): `<config>/themes/*.json` (`~/.config/samcode/themes`),
 * the same format as the built-ins with `extends` and `defs`. A file that does not parse or validate
 * is reported and left out; a theme that cannot be resolved falls back to samcode-dark (`loadTheme`).
 * `watchThemes` reports changes so they apply live (polling: `fs.watch` differs per OS).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { BUILTIN_THEMES, parseThemeFile, ThemeError } from './engine.js';
import type { ThemeFile } from './tokens.js';

export interface CustomThemes {
  themes: Map<string, ThemeFile>;
  errors: { file: string; message: string }[];
}

/** How often the themes folder is checked; small, and the same on every OS (fs.watch is not). */
export const THEME_POLL_MS = 400;

export function loadCustomThemes(dir: string | undefined): CustomThemes {
  const out: CustomThemes = { themes: new Map(), errors: [] };
  if (!dir || !existsSync(dir)) return out;
  for (const name of readdirSync(dir).sort()) {
    if (!name.endsWith('.json')) continue;
    const file = join(dir, name);
    try {
      const theme = parseThemeFile(JSON.parse(readFileSync(file, 'utf8')));
      if (BUILTIN_THEMES.has(theme.name)) {
        out.errors.push({ file, message: `"${theme.name}" is a built-in theme name; choose another name` });
        continue;
      }
      out.themes.set(theme.name, theme);
    } catch (err) {
      const message = err instanceof ThemeError ? err.message : `not valid JSON (${(err as Error).message})`;
      out.errors.push({ file, message });
    }
  }
  return out;
}

/** One line per problem, for notes, `/settings` and (Task 8.5) `samcode doctor`. */
export function themeErrorText(errors: CustomThemes['errors']): string | undefined {
  if (errors.length === 0) return undefined;
  return errors.map((e) => `${basename(e.file)}: ${e.message}`).join('\n');
}

/** Names, sizes and times of the `.json` files: changes when a theme is added, edited or removed. */
function signature(dir: string): string {
  if (!existsSync(dir)) return '';
  try {
    return readdirSync(dir)
      .filter((n) => n.endsWith('.json'))
      .sort()
      .map((n) => {
        const s = statSync(join(dir, n));
        return `${n}:${s.size}:${s.mtimeMs}`;
      })
      .join('|');
  } catch {
    return '';
  }
}

/**
 * Call `onChange` when a theme file is added, changed or removed (also once the folder is created).
 * Polls every `THEME_POLL_MS`; the timer does not keep the process alive. Stops when `signal` aborts.
 */
export function watchThemes(dir: string, onChange: () => void, signal: AbortSignal, intervalMs = THEME_POLL_MS): void {
  let last = signature(dir);
  const timer = setInterval(() => {
    const now = signature(dir);
    if (now === last) return;
    last = now;
    onChange();
  }, intervalMs);
  timer.unref?.();
  signal.addEventListener('abort', () => clearInterval(timer));
}
