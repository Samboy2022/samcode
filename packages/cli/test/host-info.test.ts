import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CostTracker, type ModelRef } from '@samcode-code/core';
import { describe, expect, it } from 'vitest';
import { createHostInfo } from '../src/host-info.js';

const usage = (input: number) => ({ input, output: 100, cacheRead: 0, cacheWrite: 0, reasoning: 0, costUsd: 0 });

describe('/cost and /status host info', () => {
  it('splits the ledger into session, today and month, and lists config files', async () => {
    let now = new Date('2026-12-13T10:00:00Z');
    const tracker = new CostTracker({
      stateDir: mkdtempSync(join(tmpdir(), 'samcode-cost-')),
      price: (ref) => (ref === 'a/priced' ? { cost: { input: 1, output: 2 } } : undefined),
      now: () => now,
    });
    const model = 'a/priced' as ModelRef;
    tracker.record({ sessionId: 'old', turnId: 't0', model, usage: usage(1_000_000) });
    now = new Date('2026-12-14T10:00:00Z');
    tracker.record({ sessionId: 's1', turnId: 't1', model, usage: usage(1_000_000) });
    tracker.record({ sessionId: 's1', turnId: 't2', model: 'b/free' as ModelRef, usage: usage(10) });
    const host = createHostInfo({
      version: '0.4.0',
      tracker,
      now: () => now,
      configService: {
        layers: () =>
          [
            { files: ['/home/u/.config/samcode/config.json'] },
            { files: ['/p/samcode.json', '/p/.samcode/config.local.json'] },
          ] as never,
      },
    });
    expect(host.configFiles).toEqual([
      '/home/u/.config/samcode/config.json',
      '/p/samcode.json',
      '/p/.samcode/config.local.json',
    ]);
    const r = await host.costReport?.('s1');
    expect(r?.session.input).toBe(1_000_010);
    expect(r?.session.unpriced).toEqual(['b/free']);
    expect(r?.today.input).toBe(1_000_010);
    expect(r?.month.input).toBe(2_000_010);
    expect(Object.keys(r?.byModel ?? {}).sort()).toEqual(['a/priced', 'b/free']);
    expect((await host.costReport?.(undefined))?.session.input).toBe(0);
  });
});
