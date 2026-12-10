/**
 * Bundle size budget (CI `bundle size` job, Task 1.5). Run after a build.
 *   bun scripts/check-size.ts            checks dist/npm/index.js and every dist/bin/samcode-* present
 * Budgets are deliberately loose; tighten them as the real app replaces the prototype.
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const MB = 1024 * 1024;

export const BUDGETS = {
  npmBundle: 10 * MB, // dist/npm/index.js (Node bundle, today ≈ 7.3 MB incl. the prototype UI)
  binary: 110 * MB, // each binary embeds Bun: 71–97 MB today ([S06] §4 estimated 50–90 MB; see D12)
} as const;

interface Row {
  file: string;
  size: number;
  budget: number;
}

function rows(): Row[] {
  const out: Row[] = [];
  const npm = join(ROOT, 'dist/npm/index.js');
  if (existsSync(npm)) out.push({ file: 'dist/npm/index.js', size: statSync(npm).size, budget: BUDGETS.npmBundle });
  const bin = join(ROOT, 'dist/bin');
  if (existsSync(bin)) {
    for (const name of readdirSync(bin)
      .filter((n) => n.startsWith('samcode-'))
      .sort()) {
      out.push({ file: `dist/bin/${name}`, size: statSync(join(bin, name)).size, budget: BUDGETS.binary });
    }
  }
  return out;
}

const found = rows();
if (found.length === 0) {
  process.stderr.write('Nothing to check: run `bun run build` first.\n');
  process.exit(1);
}
let failed = false;
const lines = ['| File | Size | Budget | |', '|---|---|---|---|'];
for (const r of found) {
  const ok = r.size <= r.budget;
  failed ||= !ok;
  lines.push(`| ${r.file} | ${(r.size / MB).toFixed(1)} MB | ${(r.budget / MB).toFixed(0)} MB | ${ok ? '✅' : '❌'} |`);
}
const report = `${lines.join('\n')}\n`;
process.stdout.write(report);
if (process.env.GITHUB_STEP_SUMMARY) {
  const { appendFileSync } = await import('node:fs');
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Bundle size\n\n${report}\n`);
}
if (failed) {
  process.stderr.write('Size budget exceeded.\n');
  process.exit(1);
}
