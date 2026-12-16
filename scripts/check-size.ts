/**
 * Bundle size budget (CI `bundle size` job, Task 1.5). Run after a build.
 *   bun scripts/check-size.ts            checks the npm bundle (all its files) and every dist/bin/samcode-* present
 * Budgets are deliberately loose; tighten them as the real app replaces the prototype.
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const MB = 1024 * 1024;

export const BUDGETS = {
  npmBundle: 16 * MB, // dist/npm, entry + lazy chunks (minified; ≈ 13.8 MB at Phase 7 incl. shiki, unpdf, hono, provider SDKs)
  binary: 120 * MB, // each binary embeds Bun + bytecode (≈ 111 MB at Phase 7; see D12)
} as const;

interface Row {
  file: string;
  size: number;
  budget: number;
}

function rows(): Row[] {
  const out: Row[] = [];
  const npm = join(ROOT, 'dist/npm');
  if (existsSync(join(npm, 'index.js'))) {
    // The whole bundle counts, not just the entry file: splitting must not hide size.
    const total = readdirSync(npm, { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.(js|wasm|node)$/.test(f) && !f.startsWith('bin'))
      .reduce((sum, f) => sum + statSync(join(npm, f)).size, 0);
    out.push({ file: 'dist/npm (index.js + chunks)', size: total, budget: BUDGETS.npmBundle });
  }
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
