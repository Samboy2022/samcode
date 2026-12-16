import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * The specification pack is maintainer-only (not in the public repository): checks against it
 * run where `specs/` exists and are skipped in a fresh clone.
 */
export const HAS_SPECS = existsSync(fileURLToPath(new URL('../../../specs/05-ARCHITECTURE.md', import.meta.url)));

/** Read a spec file from `specs/` so tests can check canonical names against it. */
export function readSpec(file: string): string {
  return readFileSync(fileURLToPath(new URL(`../../../specs/${file}`, import.meta.url)), 'utf8');
}

/** The text of a `## <heading>` section, up to the next `## ` heading. */
export function specSection(file: string, heading: string): string {
  const text = readSpec(file);
  const start = text.indexOf(`\n## ${heading}`);
  if (start < 0) throw new Error(`Section "## ${heading}" not found in specs/${file}`);
  const end = text.indexOf('\n## ', start + 1);
  return text.slice(start, end < 0 ? undefined : end);
}
