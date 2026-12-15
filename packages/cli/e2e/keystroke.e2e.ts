/**
 * NFR-1 ([S02]): keystroke-to-render ≤ 16 ms. Types into the input box of the real TUI in a PTY and
 * times each key from the write to the first output that follows. Reports median and p95; the gate
 * is the median (a loaded CI machine adds noise to single keys).
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from '@lydell/node-pty';
import { describe, expect, it } from 'vitest';

const entry = fileURLToPath(new URL('../src/index.ts', import.meta.url));
const KEYS = 40;
const GAP_MS = 120;

describe('NFR-1 keystroke-to-render (PTY)', () => {
  it('median ≤ 16 ms over 40 keys typed into the input box', async () => {
    const root = mkdtempSync(join(tmpdir(), 'samcode-keys-'));
    const project = join(root, 'project');
    const config = join(root, 'config');
    mkdirSync(project);
    mkdirSync(config);
    writeFileSync(join(config, 'config.jsonc'), JSON.stringify({ theme: 'samcode-dark' }));
    const p = spawn('bun', [entry, '-m', 'mock/m'], {
      name: 'xterm-256color',
      cols: 100,
      rows: 30,
      cwd: project,
      env: {
        PATH: process.env.PATH ?? '',
        TERM: 'xterm-256color',
        SAMCODE_CONFIG_DIR: config,
        SAMCODE_DATA_DIR: join(root, 'data'),
        HOME: root,
        SAMCODE_TEST_MODEL: `mock:${join(root, 'none.json')}`,
      },
    });
    writeFileSync(join(root, 'none.json'), '["ok"]');
    let out = '';
    let waiting: ((t: number) => void) | undefined;
    p.onData((d) => {
      out += d;
      waiting?.(performance.now());
      waiting = undefined;
    });
    const until = async (text: string) => {
      const end = Date.now() + 20_000;
      while (!out.includes(text) && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
    };
    try {
      await until('Do you trust');
      p.write('\r');
      await until('Ask anything');
      await new Promise((r) => setTimeout(r, 500));
      const times: number[] = [];
      for (let i = 0; i < KEYS; i++) {
        const rendered = new Promise<number>((resolve) => {
          waiting = resolve;
        });
        const start = performance.now();
        p.write(String.fromCharCode(97 + (i % 26)));
        times.push((await rendered) - start);
        await new Promise((r) => setTimeout(r, GAP_MS));
      }
      times.sort((a, b) => a - b);
      const median = times[Math.floor(times.length / 2)] ?? Number.POSITIVE_INFINITY;
      const p95 = times[Math.floor(times.length * 0.95)] ?? Number.POSITIVE_INFINITY;
      process.stdout.write(`keystroke-to-render: median ${median.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms\n`);
      expect(median).toBeLessThanOrEqual(16);
    } finally {
      p.kill();
    }
  });
});
