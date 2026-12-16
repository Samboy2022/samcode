/**
 * Update checker, install-method detector, SHA-256 verification, and atomic binary self-replace
 * ([S06] §7, [S16] T8, Task 8.4 / S13.2).
 */
import { createHash } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

export type InstallMethod = 'npm' | 'homebrew' | 'scoop' | 'script' | 'binary';
export type UpdateChannel = 'stable' | 'beta' | 'nightly';

export interface UpdateCheckCache {
  checkedAt: string;
  latestVersion: string;
  channel: UpdateChannel;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  fromCache: boolean;
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/** Detect how SamCode was installed from its executable path and environment ([S06] §7). */
export function detectInstallMethod(
  execPath: string = process.execPath,
  argv1: string = process.argv[1] ?? '',
): InstallMethod {
  const norm = `${execPath} ${argv1}`.replace(/\\/g, '/').toLowerCase();
  if (
    norm.includes('/node_modules/') ||
    norm.includes('/npm/') ||
    norm.includes('/pnpm/') ||
    norm.includes('/.bun/install/')
  ) {
    return 'npm';
  }
  if (norm.includes('/homebrew/') || norm.includes('/linuxbrew/') || norm.includes('/cellar/')) {
    return 'homebrew';
  }
  if (norm.includes('/scoop/apps/')) {
    return 'scoop';
  }
  if (norm.includes('/.samcode/bin/') || norm.includes('/samcode/bin/')) {
    return 'script';
  }
  return 'binary';
}

/** Compare two semver strings (`a > b` → 1, `a < b` → -1, equal → 0). */
export function compareSemver(a: string, b: string): number {
  const parse = (v: string) => {
    const [core, pre] = v.replace(/^v/, '').split('-', 2);
    const nums = (core ?? '0.0.0').split('.').map((n) => Number.parseInt(n, 10) || 0);
    return { major: nums[0] ?? 0, minor: nums[1] ?? 0, patch: nums[2] ?? 0, pre };
  };
  const pa = parse(a);
  const pb = parse(b);
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
  if (pa.pre === pb.pre) return 0;
  if (pa.pre === undefined) return 1; // stable > prerelease
  if (pb.pre === undefined) return -1;
  return pa.pre > pb.pre ? 1 : -1;
}

/** Parse a `SHA256SUMS` manifest into `{ filename: sha256hex }`. */
export function parseSha256Sums(content: string): Record<string, string> {
  const map: Record<string, string> = {};
  for (const line of content.split(/\r?\n/)) {
    const m = /^([a-fA-F0-9]{64})\s+\*?(\S+)$/.exec(line.trim());
    if (m?.[1] && m[2]) map[m[2]] = m[1].toLowerCase();
  }
  return map;
}

/** Compute SHA-256 hex digest of a file and verify against expected digest ([S16] T8). */
export function verifyFileSha256(filePath: string, expectedHex: string): { ok: boolean; actual: string } {
  const actual = createHash('sha256').update(readFileSync(filePath)).digest('hex').toLowerCase();
  return { ok: actual === expectedHex.trim().toLowerCase(), actual };
}

/**
 * Atomically replace a running binary with a verified replacement.
 * On Windows, renames the running `.exe` to `.old` first so the new binary can take its place ([S06] §7).
 */
export function atomicReplaceBinary(
  targetPath: string,
  newBinaryPath: string,
  platform: NodeJS.Platform = process.platform,
): void {
  mkdirSync(dirname(targetPath), { recursive: true });
  if (platform === 'win32') {
    const oldPath = `${targetPath}.old`;
    if (existsSync(oldPath)) rmSync(oldPath, { force: true });
    if (existsSync(targetPath)) renameSync(targetPath, oldPath);
    copyFileSync(newBinaryPath, targetPath);
    return;
  }
  const tmpPath = `${targetPath}.new.${process.pid}`;
  copyFileSync(newBinaryPath, tmpPath);
  chmodSync(tmpPath, 0o755);
  renameSync(tmpPath, targetPath);
}

/**
 * Daily non-blocking update check cached in `<stateDir>/update-check.json` ([S05] §5.1, Task 8.4).
 * Never throws on network errors.
 */
export async function checkForUpdate(opts: {
  currentVersion: string;
  stateDir: string;
  channel?: UpdateChannel;
  repo?: string;
  fetch?: typeof fetch;
  now?: () => number;
  maxAgeMs?: number;
}): Promise<UpdateCheckResult | undefined> {
  const channel = opts.channel ?? 'stable';
  const cachePath = join(opts.stateDir, 'update-check.json');
  const now = opts.now ?? (() => Date.now());
  const maxAgeMs = opts.maxAgeMs ?? ONE_DAY_MS;

  if (existsSync(cachePath)) {
    try {
      const cached = JSON.parse(readFileSync(cachePath, 'utf8')) as UpdateCheckCache;
      if (cached.channel === channel && now() - Date.parse(cached.checkedAt) < maxAgeMs) {
        return {
          currentVersion: opts.currentVersion,
          latestVersion: cached.latestVersion,
          updateAvailable: compareSemver(cached.latestVersion, opts.currentVersion) > 0,
          fromCache: true,
        };
      }
    } catch {
      // corrupt cache → refresh
    }
  }

  const repo = opts.repo ?? 'samcode-org/samcode';
  const fetchFn = opts.fetch ?? globalThis.fetch;
  try {
    const url =
      channel === 'stable'
        ? `https://api.github.com/repos/${repo}/releases/latest`
        : `https://api.github.com/repos/${repo}/releases?per_page=10`;
    const res = await fetchFn(url, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'samcode-update-check' },
    });
    if (!res.ok) return undefined;
    let tag: string | undefined;
    if (channel === 'stable') {
      const data = (await res.json()) as { tag_name?: string };
      tag = data.tag_name;
    } else {
      const list = (await res.json()) as { tag_name?: string; prerelease?: boolean }[];
      const match = list.find((r) => r.tag_name?.includes(`-${channel}`));
      tag = match?.tag_name;
    }
    if (!tag) return undefined;
    const latestVersion = tag.replace(/^v/, '');
    mkdirSync(opts.stateDir, { recursive: true });
    writeFileSync(
      cachePath,
      `${JSON.stringify({ checkedAt: new Date(now()).toISOString(), latestVersion, channel } satisfies UpdateCheckCache, null, 2)}\n`,
      'utf8',
    );
    return {
      currentVersion: opts.currentVersion,
      latestVersion,
      updateAvailable: compareSemver(latestVersion, opts.currentVersion) > 0,
      fromCache: false,
    };
  } catch {
    return undefined;
  }
}
