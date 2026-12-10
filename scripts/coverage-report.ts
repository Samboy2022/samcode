/**
 * Turns Vitest's `coverage/coverage-summary.json` into a Markdown table per package (CI job summary + PR comment).
 * The `core` row shows the [S15] §4 gate: ≥ 80 % lines. With `--gate` (or SAMCODE_COVERAGE_GATE=1, set by CI on
 * `main`) the script exits 1 when core is below the gate.
 */
import { existsSync, readFileSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const GATE = 80;

interface Totals {
  lines: { total: number; covered: number };
}

const file = resolve(ROOT, 'coverage/coverage-summary.json');
if (!existsSync(file)) {
  process.stdout.write('### Coverage\n\nNo coverage data (coverage/coverage-summary.json missing).\n');
  process.exit(0);
}
const data = JSON.parse(readFileSync(file, 'utf8')) as Record<string, Totals>;

const perPackage = new Map<string, { covered: number; total: number }>();
for (const [path, cov] of Object.entries(data)) {
  if (path === 'total') continue;
  const rel = relative(ROOT, path).split(sep).join('/');
  const pkg = rel.match(/^packages\/([^/]+)\//)?.[1] ?? 'other';
  const acc = perPackage.get(pkg) ?? { covered: 0, total: 0 };
  acc.total += cov.lines.total;
  acc.covered += cov.lines.covered;
  perPackage.set(pkg, acc);
}
const rows = [...perPackage.entries()].sort(([a], [b]) => a.localeCompare(b));
const out = ['### Coverage (lines)', '', '| Package | Lines | Covered | Gate |', '|---|---|---|---|'];
for (const [pkg, { covered, total }] of rows) {
  const pct = total === 0 ? 100 : (covered / total) * 100;
  const gate = pkg === 'core' ? (pct >= GATE ? `✅ ≥ ${GATE} %` : `❌ < ${GATE} % (fails main)`) : '—';
  out.push(`| ${pkg} | ${pct.toFixed(1)} % | ${covered}/${total} | ${gate} |`);
}
process.stdout.write(`${out.join('\n')}\n`);

const enforce = process.argv.includes('--gate') || process.env.SAMCODE_COVERAGE_GATE === '1';
const core = perPackage.get('core');
const corePct = core && core.total > 0 ? (core.covered / core.total) * 100 : 100;
if (enforce && corePct < GATE) {
  process.stderr.write(`Coverage gate failed: core lines ${corePct.toFixed(1)} % < ${GATE} %.\n`);
  process.exit(1);
}
