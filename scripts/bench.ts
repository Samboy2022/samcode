/**
 * Performance & NFR benchmark script ([S02] NFR-1..NFR-2, [S15] §6, Task 8.8).
 *
 * Measures:
 * - Binary startup (`--version`, target ≤ 400 ms)
 * - Node npm bundle startup (`--version`, target ≤ 800 ms)
 *
 * Usage:
 *   bun scripts/bench.ts              # measure and print Markdown report
 *   bun scripts/bench.ts --check      # fail if startup exceeds NFR budget or regresses > 15% vs baseline
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..');
const RUNS = 5;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function measureCommand(cmd: string, args: string[]): number {
  const samples: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const t0 = performance.now();
    const r = spawnSync(cmd, args, { cwd: ROOT, stdio: 'ignore' });
    if (r.status !== 0) {
      throw new Error(`Benchmark command failed: ${cmd} ${args.join(' ')} (exit ${r.status})`);
    }
    samples.push(Math.round(performance.now() - t0));
  }
  return median(samples);
}

const currentBinName = (() => {
  const os = process.platform === 'win32' ? 'windows' : process.platform;
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  return `samcode-${os}-${arch}${process.platform === 'win32' ? '.exe' : ''}`;
})();

const binPath = join(ROOT, 'dist', 'bin', currentBinName);
const npmPath = join(ROOT, 'dist', 'npm', 'bin', 'samcode.js');

const results: { binaryStartupMs?: number; nodeStartupMs?: number } = {};
const check = process.argv.includes('--check');
const saveBaseline = process.argv.includes('--save-baseline');
const baselinePath = join(ROOT, 'scripts', 'bench-baseline.json');

if (existsSync(binPath)) {
  results.binaryStartupMs = measureCommand(binPath, ['--version']);
}
if (existsSync(npmPath)) {
  results.nodeStartupMs = measureCommand('node', [npmPath, '--version']);
}

const lines = [
  '### SamCode Performance Benchmark',
  '',
  '| Metric | Measured | NFR Target | Status |',
  '|---|---|---|---|',
];

let failed = false;
if (results.binaryStartupMs !== undefined) {
  const ok = results.binaryStartupMs <= 400;
  if (!ok) failed = true;
  lines.push(`| Binary startup (\`--version\`) | ${results.binaryStartupMs} ms | ≤ 400 ms | ${ok ? '✅' : '❌'} |`);
}
if (results.nodeStartupMs !== undefined) {
  const ok = results.nodeStartupMs <= 800;
  if (!ok) failed = true;
  lines.push(`| Node bundle startup (\`--version\`) | ${results.nodeStartupMs} ms | ≤ 800 ms | ${ok ? '✅' : '❌'} |`);
}

if (saveBaseline) {
  writeFileSync(baselinePath, `${JSON.stringify(results, null, 2)}\n`, 'utf8');
}

if (check && existsSync(baselinePath)) {
  const base = JSON.parse(readFileSync(baselinePath, 'utf8')) as typeof results;
  if (
    results.binaryStartupMs !== undefined &&
    base.binaryStartupMs !== undefined &&
    results.binaryStartupMs > base.binaryStartupMs * 1.15 &&
    results.binaryStartupMs - base.binaryStartupMs > 20
  ) {
    lines.push(`\n❌ Binary startup regressed > 15% vs baseline (${base.binaryStartupMs} ms).`);
    failed = true;
  }
  if (
    results.nodeStartupMs !== undefined &&
    base.nodeStartupMs !== undefined &&
    results.nodeStartupMs > base.nodeStartupMs * 1.15 &&
    results.nodeStartupMs - base.nodeStartupMs > 30
  ) {
    lines.push(`\n❌ Node startup regressed > 15% vs baseline (${base.nodeStartupMs} ms).`);
    failed = true;
  }
}

process.stdout.write(`${lines.join('\n')}\n`);
if (check && failed) process.exit(1);
