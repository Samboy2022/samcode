/**
 * Locate ripgrep for `grep` ([S04] S4.1): `SAMCODE_RIPGREP_PATH`, then `rg` on PATH, then a copy in
 * `<cache>/ripgrep/`, then download a pinned release on first use (SHA-256 checked against values
 * pinned here, D23). Anything failing → `undefined`, and `grep` uses its JS fallback.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, chmod, constants, mkdir, mkdtemp, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { delimiter, join } from 'node:path';

export const RIPGREP_VERSION = '14.1.1';

export interface RipgrepAsset {
  file: string;
  sha256: string;
}

/** `${platform}-${arch}` → release asset. Windows on ARM runs the x64 build (no arm64 asset). */
export const RIPGREP_ASSETS: Record<string, RipgrepAsset> = {
  'darwin-arm64': {
    file: 'aarch64-apple-darwin.tar.gz',
    sha256: '24ad76777745fbff131c8fbc466742b011f925bfa4fffa2ded6def23b5b937be',
  },
  'darwin-x64': {
    file: 'x86_64-apple-darwin.tar.gz',
    sha256: 'fc87e78f7cb3fea12d69072e7ef3b21509754717b746368fd40d88963630e2b3',
  },
  'linux-x64': {
    file: 'x86_64-unknown-linux-musl.tar.gz',
    sha256: '4cf9f2741e6c465ffdb7c26f38056a59e2a2544b51f7cc128ef28337eeae4d8e',
  },
  'linux-arm64': {
    file: 'aarch64-unknown-linux-gnu.tar.gz',
    sha256: 'c827481c4ff4ea10c9dc7a4022c8de5db34a5737cb74484d62eb94a95841ab2f',
  },
  'win32-x64': {
    file: 'x86_64-pc-windows-msvc.zip',
    sha256: 'd0f534024c42afd6cb4d38907c25cd2b249b79bbe6cc1dbee8e3e37c2b6e25a1',
  },
  'win32-arm64': {
    file: 'x86_64-pc-windows-msvc.zip',
    sha256: 'd0f534024c42afd6cb4d38907c25cd2b249b79bbe6cc1dbee8e3e37c2b6e25a1',
  },
};

export interface LocateRipgrepOptions {
  env?: Readonly<Record<string, string | undefined>>;
  platform?: NodeJS.Platform;
  arch?: string;
  /** `<cache>/ripgrep`. Without it nothing is downloaded. */
  cacheDir?: string;
  fetch?: typeof fetch;
  /** false = never download. */
  download?: boolean;
  assets?: Record<string, RipgrepAsset>;
  baseUrl?: string;
  onWarning?: (message: string) => void;
}

const exe = (platform: NodeJS.Platform) => (platform === 'win32' ? 'rg.exe' : 'rg');

async function executable(path: string): Promise<boolean> {
  try {
    await access(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function run(cmd: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: 'ignore' });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} exited with ${code}`))));
  });
}

async function findFile(dir: string, name: string): Promise<string | undefined> {
  for (const e of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (e.isFile() && e.name === name) return join(e.parentPath, e.name);
  }
  return undefined;
}

async function download(o: LocateRipgrepOptions, platform: NodeJS.Platform, target: string): Promise<string> {
  const key = `${platform}-${o.arch ?? process.arch}`;
  const asset = (o.assets ?? RIPGREP_ASSETS)[key];
  if (asset === undefined) throw new Error(`no ripgrep build for ${key}`);
  const url = `${o.baseUrl ?? `https://github.com/BurntSushi/ripgrep/releases/download/${RIPGREP_VERSION}`}/ripgrep-${RIPGREP_VERSION}-${asset.file}`;
  const res = await (o.fetch ?? fetch)(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  const sha = createHash('sha256').update(bytes).digest('hex');
  if (sha !== asset.sha256) throw new Error(`checksum mismatch for ${asset.file} (got ${sha})`);
  const dir = o.cacheDir as string;
  await mkdir(dir, { recursive: true });
  const work = await mkdtemp(join(dir, 'dl-'));
  try {
    const archive = join(work, asset.file);
    await writeFile(archive, bytes);
    // bsdtar (macOS, Windows 10+) and GNU tar read .tar.gz; bsdtar also reads .zip.
    await run('tar', asset.file.endsWith('.zip') ? ['-xf', archive, '-C', work] : ['-xzf', archive, '-C', work]);
    const found = await findFile(work, exe(platform));
    if (found === undefined) throw new Error(`${exe(platform)} not found in ${asset.file}`);
    await rename(found, target);
    if (platform !== 'win32') await chmod(target, 0o755);
    return target;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

const pending = new Map<string, Promise<string | undefined>>();

export function locateRipgrep(o: LocateRipgrepOptions = {}): Promise<string | undefined> {
  const env = o.env ?? process.env;
  const platform = o.platform ?? process.platform;
  const key = `${env.SAMCODE_RIPGREP_PATH ?? ''}|${env.PATH ?? ''}|${o.cacheDir ?? ''}|${o.download !== false}`;
  let p = pending.get(key);
  if (p === undefined) {
    p = (async () => {
      if (env.SAMCODE_RIPGREP_PATH && (await executable(env.SAMCODE_RIPGREP_PATH))) return env.SAMCODE_RIPGREP_PATH;
      for (const dir of (env.PATH ?? '').split(delimiter)) {
        if (dir && (await executable(join(dir, exe(platform))))) return join(dir, exe(platform));
      }
      if (o.cacheDir === undefined) return undefined;
      const cached = join(o.cacheDir, exe(platform));
      if (await executable(cached)) return cached;
      if (o.download === false) return undefined;
      try {
        return await download(o, platform, cached);
      } catch (err) {
        o.onWarning?.(`Could not download ripgrep (${(err as Error).message}); grep uses a slower built-in search.`);
        return undefined;
      }
    })();
    pending.set(key, p);
  }
  return p;
}

/** Forget located paths (tests). */
export function resetRipgrepCache(): void {
  pending.clear();
}
