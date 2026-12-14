/**
 * Theme engine ([S03] §2–§3, [S04] S7.1): built-in themes, `extends` + `defs` resolution, and
 * colour-depth adaptation (truecolor → hex, 256 → nearest xterm index, 16 → the `ansi` theme,
 * none → no colour).
 */

import { nearestXterm256, parseHex } from './color.js';
import ansi from './themes/ansi.json';
import catppuccinLatte from './themes/catppuccin-latte.json';
import catppuccinMocha from './themes/catppuccin-mocha.json';
import dracula from './themes/dracula.json';
import gruvboxDark from './themes/gruvbox-dark.json';
import highContrastDark from './themes/high-contrast-dark.json';
import highContrastLight from './themes/high-contrast-light.json';
import nord from './themes/nord.json';
import oneDark from './themes/one-dark.json';
import samcodeDark from './themes/samcode-dark.json';
import samcodeLight from './themes/samcode-light.json';
import solarizedLight from './themes/solarized-light.json';
import tokyoNight from './themes/tokyo-night.json';
import {
  ANSI_COLORS,
  type ThemeFile,
  ThemeFileSchema,
  type ThemeTokens,
  type ThemeType,
  TOKEN_NAMES,
  type TokenName,
} from './tokens.js';

export type ColorDepth = 'truecolor' | '256' | '16' | 'none';

export const DEFAULT_THEME = 'samcode-dark';
/** Picks samcode-dark or samcode-light from the terminal background ([S03] §3). */
export const SYSTEM_THEME = 'system';

const BUILTIN_FILES: readonly unknown[] = [
  samcodeDark,
  samcodeLight,
  highContrastDark,
  highContrastLight,
  tokyoNight,
  catppuccinMocha,
  catppuccinLatte,
  dracula,
  gruvboxDark,
  nord,
  oneDark,
  solarizedLight,
  ansi,
];

/** A theme file that failed to load; `/settings` and `samcode doctor` show it ([S03] §3.1). */
export class ThemeError extends Error {
  constructor(
    message: string,
    readonly source?: string,
  ) {
    super(source ? `${source}: ${message}` : message);
    this.name = 'ThemeError';
  }
}

/** Validate a theme file. */
export function parseThemeFile(value: unknown, source?: string): ThemeFile {
  const r = ThemeFileSchema.safeParse(value);
  if (r.success) return r.data;
  const issue = r.error.issues[0];
  throw new ThemeError(`${issue?.path.join('.') || '(root)'}: ${issue?.message ?? 'invalid theme'}`, source);
}

/** Built-in themes by name, in [S03] §3 order. */
export const BUILTIN_THEMES: ReadonlyMap<string, ThemeFile> = new Map(
  BUILTIN_FILES.map((f) => {
    const t = parseThemeFile(f, 'built-in theme');
    return [t.name, t] as const;
  }),
);

export interface ResolvedTheme {
  name: string;
  type: ThemeType;
  /** Every token as `#RRGGBB`, an ANSI name or `default`. */
  tokens: ThemeTokens;
  /** shiki theme for code blocks (Task 4.4). */
  shiki?: string;
}

const isColor = (v: string): boolean =>
  parseHex(v) !== undefined || (ANSI_COLORS as readonly string[]).includes(v) || v === 'default';

/**
 * Resolve a theme: follow `extends` (to built-ins or `extra` themes), apply `defs`, and check that
 * every token ends up a colour. Throws `ThemeError` for unknown parents, cycles and bad references.
 */
export function resolveTheme(
  name: string,
  extra: ReadonlyMap<string, ThemeFile> = new Map(),
  seen: readonly string[] = [],
): ResolvedTheme {
  const file = extra.get(name) ?? BUILTIN_THEMES.get(name);
  if (!file) throw new ThemeError(`unknown theme "${name}"`);
  if (seen.includes(name)) throw new ThemeError(`"extends" loops: ${[...seen, name].join(' → ')}`, name);
  const parent = file.extends
    ? resolveTheme(file.extends, extra, [...seen, name])
    : name === DEFAULT_THEME
      ? undefined
      : resolveTheme(DEFAULT_THEME, extra, [...seen, name]);
  const tokens = { ...(parent?.tokens ?? {}) } as ThemeTokens;
  for (const [token, raw] of Object.entries(file.tokens ?? {})) {
    const value = file.defs?.[raw] ?? raw;
    if (!isColor(value)) throw new ThemeError(`tokens.${token}: "${raw}" is not a colour or a defs name`, name);
    tokens[token as TokenName] = value;
  }
  const missing = TOKEN_NAMES.filter((t) => tokens[t] === undefined);
  if (missing.length > 0) throw new ThemeError(`missing tokens: ${missing.join(', ')}`, name);
  const shiki = file.syntax?.shiki ?? parent?.shiki;
  return { name: file.name, type: file.type, tokens, ...(shiki ? { shiki } : {}) };
}

/** A theme ready to paint: `color(token)` gives an Ink colour for the terminal's depth. */
export interface Theme extends ResolvedTheme {
  depth: ColorDepth;
  /** Ink `color`/`backgroundColor` value, or undefined for "terminal default / no colour". */
  color(token: TokenName): string | undefined;
  /** True when colour is off: components use bold/underline/inverse for meaning ([S03] §3.2, §9). */
  mono: boolean;
}

/** Precomputed per theme and depth ([S03] §3.2 "precomputed per theme at load"). */
const cache = new Map<string, Record<TokenName, string | undefined>>();

function adapt(theme: ResolvedTheme, depth: ColorDepth): Record<TokenName, string | undefined> {
  const key = `${theme.name}\u0000${depth}\u0000${JSON.stringify(theme.tokens)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  // 16 colours: the `ansi` theme, which always matches the user's terminal scheme.
  const source = depth === '16' ? (resolveTheme('ansi').tokens as ThemeTokens) : theme.tokens;
  const out = {} as Record<TokenName, string | undefined>;
  for (const t of TOKEN_NAMES) {
    const v = source[t];
    if (depth === 'none' || v === 'default') out[t] = undefined;
    else if (depth === '256' && parseHex(v)) out[t] = `ansi256(${nearestXterm256(v)})`;
    else out[t] = v;
  }
  cache.set(key, out);
  return out;
}

export function createTheme(resolved: ResolvedTheme, depth: ColorDepth): Theme {
  const colors = adapt(resolved, depth);
  return { ...resolved, depth, mono: depth === 'none', color: (token) => colors[token] };
}

/**
 * The theme for a config value: `system` uses the detected background, an unknown or broken theme
 * falls back to samcode-dark and reports why ([S03] §3.1).
 */
export function loadTheme(
  name: string | undefined,
  opts: { depth: ColorDepth; background?: ThemeType; custom?: ReadonlyMap<string, ThemeFile> },
): { theme: Theme; error?: ThemeError } {
  const wanted =
    !name || name === SYSTEM_THEME ? (opts.background === 'light' ? 'samcode-light' : DEFAULT_THEME) : name;
  try {
    return { theme: createTheme(resolveTheme(wanted, opts.custom), opts.depth) };
  } catch (err) {
    const error = err instanceof ThemeError ? err : new ThemeError(String(err), wanted);
    return { theme: createTheme(resolveTheme(DEFAULT_THEME), opts.depth), error };
  }
}

/** Theme names for pickers: built-ins, then custom ones, plus `system`. */
export function themeNames(custom: ReadonlyMap<string, ThemeFile> = new Map()): string[] {
  return [SYSTEM_THEME, ...BUILTIN_THEMES.keys(), ...[...custom.keys()].filter((n) => !BUILTIN_THEMES.has(n))];
}
