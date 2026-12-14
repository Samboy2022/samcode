/**
 * Terminal detection for themes ([S03] §3, §3.2):
 * - colour depth from `NO_COLOR`/`--no-color`, `FORCE_COLOR`, `COLORTERM`, `TERM` (and `supports-color`
 *   for the rest);
 * - background (for the `system` theme): OSC 11 query → `COLORFGBG` → dark.
 */
import supportsColor from 'supports-color';
import { luminance } from './color.js';
import type { ColorDepth } from './engine.js';
import type { ThemeType } from './tokens.js';

type Env = Readonly<Record<string, string | undefined>>;

export interface DepthOptions {
  env?: Env;
  /** `--no-color` was passed. */
  noColor?: boolean;
  /** Is the output a terminal? Not a terminal → no colour unless FORCE_COLOR. */
  isTTY?: boolean;
  /** Result of `supports-color` for the stream (tests pass their own). */
  supports?: { has256?: boolean; has16m?: boolean; hasBasic?: boolean } | false;
}

export function detectColorDepth(o: DepthOptions = {}): ColorDepth {
  const env = o.env ?? process.env;
  // NO_COLOR (any non-empty value, https://no-color.org) and --no-color win over everything.
  if (o.noColor || (env.NO_COLOR !== undefined && env.NO_COLOR !== '')) return 'none';
  const force = env.FORCE_COLOR;
  if (force !== undefined) {
    if (force === '0' || force === 'false') return 'none';
    if (force === '1' || force === '' || force === 'true') return '16';
    if (force === '2') return '256';
    if (force === '3') return 'truecolor';
  }
  if (o.isTTY === false && force === undefined) return 'none';
  const colorterm = env.COLORTERM?.toLowerCase();
  if (colorterm === 'truecolor' || colorterm === '24bit') return 'truecolor';
  const term = env.TERM?.toLowerCase() ?? '';
  if (term === 'dumb') return 'none';
  if (term.endsWith('-direct') || term.includes('truecolor')) return 'truecolor';
  if (env.WT_SESSION) return 'truecolor'; // Windows Terminal
  if (term.includes('256')) return '256';
  const s = o.supports ?? supportsColor.stdout;
  if (s) {
    if (s.has16m) return 'truecolor';
    if (s.has256) return '256';
    if (s.hasBasic) return '16';
  }
  return term ? '16' : 'none';
}

/** `COLORFGBG="15;0"` (fg;bg, sometimes fg;x;bg): background index 0–6 or 8 is dark, 7 and 9–15 light. */
export function backgroundFromColorFgBg(value: string | undefined): ThemeType | undefined {
  if (!value) return undefined;
  const bg = Number(value.split(';').at(-1));
  if (!Number.isInteger(bg) || bg < 0 || bg > 15) return undefined;
  return bg === 7 || bg >= 9 ? 'light' : 'dark';
}

/** Parse an OSC 11 reply (`ESC ] 11 ; rgb:RRRR/GGGG/BBBB BEL|ST`) into dark/light. */
export function parseOsc11(reply: string): ThemeType | undefined {
  const m = /\]11;rgb:([0-9a-f]{1,4})\/([0-9a-f]{1,4})\/([0-9a-f]{1,4})/i.exec(reply);
  if (!m) return undefined;
  const to8 = (h: string): number => Math.round((Number.parseInt(h, 16) / (16 ** h.length - 1)) * 255);
  const rgb = [to8(m[1] ?? '0'), to8(m[2] ?? '0'), to8(m[3] ?? '0')] as const;
  return luminance(rgb) > 0.3 ? 'light' : 'dark';
}

export interface OscStreams {
  stdin: NodeJS.ReadStream;
  stdout: NodeJS.WriteStream;
}

/**
 * Ask the terminal for its background colour (OSC 11). Resolves undefined when stdin/stdout are not
 * terminals, the terminal does not answer within `timeoutMs`, or the answer cannot be parsed.
 * Must run before Ink takes over stdin.
 */
export function queryOsc11(streams: OscStreams, timeoutMs = 120): Promise<ThemeType | undefined> {
  const { stdin, stdout } = streams;
  if (!stdin.isTTY || !stdout.isTTY || typeof stdin.setRawMode !== 'function') return Promise.resolve(undefined);
  return new Promise((resolve) => {
    let buf = '';
    const wasRaw = stdin.isRaw;
    // Read the way Ink does ('readable' + read()): a 'data' listener would switch stdin to flowing
    // mode, and under Bun Ink then never receives a key press.
    const done = (value: ThemeType | undefined): void => {
      clearTimeout(timer);
      stdin.off('readable', onReadable);
      stdin.setRawMode(wasRaw);
      resolve(value);
    };
    const onReadable = (): void => {
      for (let chunk = stdin.read(); chunk !== null; chunk = stdin.read()) buf += String(chunk);
      const parsed = parseOsc11(buf);
      if (parsed || buf.includes('\u0007') || buf.includes('\u001b\\')) done(parsed);
    };
    const timer = setTimeout(() => done(undefined), timeoutMs);
    stdin.setRawMode(true);
    stdin.on('readable', onReadable);
    stdout.write('\u001b]11;?\u0007');
  });
}

/** Background for the `system` theme: OSC 11, then `COLORFGBG`, then dark ([S03] §3). */
export async function detectBackground(
  o: { env?: Env; streams?: OscStreams; timeoutMs?: number } = {},
): Promise<ThemeType> {
  const osc = o.streams ? await queryOsc11(o.streams, o.timeoutMs) : undefined;
  return osc ?? backgroundFromColorFgBg((o.env ?? process.env).COLORFGBG) ?? 'dark';
}

/**
 * Whether the terminal shows OSC 8 hyperlinks ([S03] §4 "OSC 8 hyperlinks when supported").
 * `FORCE_HYPERLINK=1|0` wins; otherwise known terminals only. tmux, Apple Terminal and CI get plain
 * underlined text with the URL after it.
 */
export function supportsHyperlinks(o: { env?: Env; isTTY?: boolean } = {}): boolean {
  const env = o.env ?? process.env;
  const force = env.FORCE_HYPERLINK;
  if (force !== undefined && force !== '') return force !== '0' && force !== 'false';
  if (!o.isTTY || env.CI || env.TMUX || env.STY) return false;
  if (env.WT_SESSION || env.KITTY_WINDOW_ID || env.TERM === 'xterm-kitty' || env.KONSOLE_VERSION) return true;
  if (Number(env.VTE_VERSION ?? 0) >= 5000) return true;
  switch (env.TERM_PROGRAM) {
    case 'iTerm.app': {
      const [major = 0, minor = 0] = (env.TERM_PROGRAM_VERSION ?? '').split('.').map(Number);
      return major > 3 || (major === 3 && minor >= 1);
    }
    case 'WezTerm':
    case 'vscode':
    case 'ghostty':
    case 'Hyper':
    case 'Tabby':
      return true;
    default:
      return false;
  }
}
