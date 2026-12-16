import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  atomicReplaceBinary,
  checkForUpdate,
  compareSemver,
  detectInstallMethod,
  parseSha256Sums,
  verifyFileSha256,
} from '../../src/index.js';

const dirs: string[] = [];
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'samcode-update-'));
  dirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('Update engine (Task 8.4 / S13.2)', () => {
  it('detects install methods and compares semver correctly', () => {
    expect(detectInstallMethod('/usr/local/lib/node_modules/@samcode-code/cli/bin/samcode.js', '')).toBe('npm');
    expect(detectInstallMethod('/opt/homebrew/Cellar/samcode/1.0.0/bin/samcode', '')).toBe('homebrew');
    expect(detectInstallMethod('C:\\Users\\u\\scoop\\apps\\samcode\\current\\samcode.exe', '')).toBe('scoop');
    expect(detectInstallMethod('/home/u/.samcode/bin/samcode', '')).toBe('script');
    expect(detectInstallMethod('/usr/local/bin/samcode', '')).toBe('binary');

    expect(compareSemver('1.1.0', '1.0.0')).toBe(1);
    expect(compareSemver('1.0.0', '1.0.0-beta.1')).toBe(1);
    expect(compareSemver('1.0.0', '1.0.0')).toBe(0);
    expect(compareSemver('0.9.0', '1.0.0')).toBe(-1);
  });

  it('verifies SHA256SUMS and performs atomic binary replacement (POSIX + Windows .old)', () => {
    const dir = tempDir();
    const bin = join(dir, 'samcode');
    const next = join(dir, 'samcode-new');
    writeFileSync(bin, 'v1');
    writeFileSync(next, 'v2-binary');

    const digest = createHash('sha256').update('v2-binary').digest('hex');
    const sums = parseSha256Sums(`${digest}  samcode-linux-x64.tar.gz\n`);
    expect(sums['samcode-linux-x64.tar.gz']).toBe(digest);
    expect(verifyFileSha256(next, digest).ok).toBe(true);
    expect(verifyFileSha256(next, '0'.repeat(64)).ok).toBe(false);

    atomicReplaceBinary(bin, next, 'linux');
    expect(readFileSync(bin, 'utf8')).toBe('v2-binary');

    const winBin = join(dir, 'samcode.exe');
    writeFileSync(winBin, 'win-v1');
    atomicReplaceBinary(winBin, next, 'win32');
    expect(readFileSync(winBin, 'utf8')).toBe('v2-binary');
    expect(existsSync(`${winBin}.old`)).toBe(true);
    expect(readFileSync(`${winBin}.old`, 'utf8')).toBe('win-v1');
  });

  it('caches daily update checks in state/update-check.json without throwing on failure', async () => {
    const stateDir = tempDir();
    const mockFetch = vi.fn(async () => new Response(JSON.stringify({ tag_name: 'v1.2.0' }), { status: 200 }));
    const r1 = await checkForUpdate({ currentVersion: '1.0.0', stateDir, fetch: mockFetch as unknown as typeof fetch });
    expect(r1).toEqual({
      currentVersion: '1.0.0',
      latestVersion: '1.2.0',
      updateAvailable: true,
      fromCache: false,
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);

    const r2 = await checkForUpdate({ currentVersion: '1.0.0', stateDir, fetch: mockFetch as unknown as typeof fetch });
    expect(r2?.fromCache).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});
