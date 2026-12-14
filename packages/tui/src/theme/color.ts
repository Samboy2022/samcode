/**
 * Colour maths for themes: hex parsing, WCAG contrast ([S03] §2.1, §9) and the nearest xterm-256
 * index for 256-colour terminals ([S03] §3.2).
 */

export type Rgb = readonly [number, number, number];

export function parseHex(hex: string): Rgb | undefined {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return undefined;
  return [Number.parseInt(m[1] ?? '0', 16), Number.parseInt(m[2] ?? '0', 16), Number.parseInt(m[3] ?? '0', 16)];
}

function channel(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance (0 black … 1 white). */
export function luminance([r, g, b]: Rgb): number {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG contrast ratio of two hex colours (1 … 21). */
export function contrastRatio(a: string, b: string): number {
  const ca = parseHex(a);
  const cb = parseHex(b);
  if (!ca || !cb) return Number.NaN;
  const [hi, lo] = [luminance(ca), luminance(cb)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** The 256 xterm palette as RGB (16 system colours use the common xterm defaults). */
export const XTERM_256: readonly Rgb[] = (() => {
  const out: Rgb[] = [
    [0, 0, 0],
    [205, 0, 0],
    [0, 205, 0],
    [205, 205, 0],
    [0, 0, 238],
    [205, 0, 205],
    [0, 205, 205],
    [229, 229, 229],
    [127, 127, 127],
    [255, 0, 0],
    [0, 255, 0],
    [255, 255, 0],
    [92, 92, 255],
    [255, 0, 255],
    [0, 255, 255],
    [255, 255, 255],
  ];
  const steps = [0, 95, 135, 175, 215, 255];
  for (const r of steps) for (const g of steps) for (const b of steps) out.push([r, g, b]);
  for (let i = 0; i < 24; i++) {
    const v = 8 + i * 10;
    out.push([v, v, v]);
  }
  return out;
})();

/**
 * Nearest xterm-256 index for a hex colour. The 16 system colours are skipped: terminals redefine
 * them, so only the fixed cube (16–231) and grey ramp (232–255) are reliable.
 */
export function nearestXterm256(hex: string): number {
  const rgb = parseHex(hex);
  if (!rgb) return 7;
  let best = 16;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = 16; i < 256; i++) {
    const c = XTERM_256[i] as Rgb;
    // Weighted distance: closer to perceived difference than plain RGB.
    const d = 2 * (c[0] - rgb[0]) ** 2 + 4 * (c[1] - rgb[1]) ** 2 + 3 * (c[2] - rgb[2]) ** 2;
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}
