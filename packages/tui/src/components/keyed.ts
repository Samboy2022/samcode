/** Lines with stable keys for rendering (lines have no identity of their own). */
export function keyed(lines: readonly string[]): { key: string; line: string }[] {
  return lines.map((line, n) => ({ key: `l${n}`, line }));
}
