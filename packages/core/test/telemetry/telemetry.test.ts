import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { costBucketFor, durationBucketFor, isTelemetryEnabled, TelemetryClient } from '../../src/index.js';

const dirs: string[] = [];
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'samcode-telemetry-'));
  dirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('Opt-in telemetry (Task 8.5 / S13.6)', () => {
  it('is strictly off by default and immediately disabled by SAMCODE_TELEMETRY=0', async () => {
    const stateDir = tempDir();
    const mockFetch = vi.fn(async () => new Response('ok', { status: 200 }));

    const offClient = new TelemetryClient({ stateDir, fetch: mockFetch as unknown as typeof fetch });
    expect(offClient.enabled).toBe(false);
    expect(await offClient.track('feature_used', { name: 'doctor' })).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();

    expect(isTelemetryEnabled(true, { SAMCODE_TELEMETRY: '0' })).toBe(false);
    const envBlocked = new TelemetryClient({
      enabled: true,
      stateDir,
      env: { SAMCODE_TELEMETRY: '0' },
      fetch: mockFetch as unknown as typeof fetch,
    });
    expect(await envBlocked.track('error', { code: 'TEST', component: 'core' })).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('sends allow-listed events when opted in and supports resetting installId', async () => {
    const stateDir = tempDir();
    const sent: unknown[] = [];
    const mockFetch = vi.fn(async (_url: string, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)));
      return new Response('ok', { status: 200 });
    });

    const client = new TelemetryClient({
      enabled: true,
      stateDir,
      env: {},
      fetch: mockFetch as unknown as typeof fetch,
    });
    const id1 = client.installId();
    expect(client.installId()).toBe(id1);
    const id2 = client.resetInstallId();
    expect(id2).not.toBe(id1);

    const ok = await client.track('session_completed', {
      turns: 3,
      steps: 7,
      toolsUsedCounts: { read: 4, edit: 2 },
      providerId: 'deepseek',
      modelFamily: 'deepseek',
      durationBucket: durationBucketFor(120_000),
      costBucket: costBucketFor(0.02),
      exitReason: 'done',
    });
    expect(ok).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      event: 'session_completed',
      installId: id2,
      properties: { durationBucket: '1-5m', costBucket: '<$0.05' },
    });
  });
});
