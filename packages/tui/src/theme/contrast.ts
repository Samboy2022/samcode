/**
 * WCAG AA check ([S03] §2.1): every text/background pair the UI actually paints must reach 4.5:1.
 * Pairs with an ANSI or `default` side are skipped (the terminal decides those colours).
 */
import { contrastRatio, parseHex } from './color.js';
import type { ResolvedTheme } from './engine.js';
import type { TokenName } from './tokens.js';

export const AA = 4.5;

/** [foreground, background] pairs painted on a theme background. */
export const PAINTED_PAIRS: readonly (readonly [TokenName, TokenName])[] = [
  ['text', 'bg'],
  ['textMuted', 'bg'],
  ['text', 'bgPanel'],
  ['textMuted', 'bgPanel'],
  ['text', 'bgSelected'],
  ['primary', 'bg'],
  ['diffAdd', 'diffAddBg'],
  ['diffDel', 'diffDelBg'],
  ['md.code', 'md.codeBg'],
];

export interface ContrastFailure {
  fg: TokenName;
  bg: TokenName;
  ratio: number;
}

export function contrastFailures(theme: ResolvedTheme, min = AA): ContrastFailure[] {
  const out: ContrastFailure[] = [];
  for (const [fg, bg] of PAINTED_PAIRS) {
    const a = theme.tokens[fg];
    const b = theme.tokens[bg];
    if (!parseHex(a) || !parseHex(b)) continue;
    const ratio = contrastRatio(a, b);
    if (ratio < min) out.push({ fg, bg, ratio: Math.round(ratio * 100) / 100 });
  }
  return out;
}
