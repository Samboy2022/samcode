/**
 * Where SamCode keeps its files ([S05] §5.1, [S10] §3).
 *
 *   Linux/macOS (XDG)                      Windows
 *   config  $XDG_CONFIG_HOME/samcode       %APPDATA%\samcode
 *           (~/.config/samcode)
 *   data    $XDG_DATA_HOME/samcode         %LOCALAPPDATA%\samcode
 *           (~/.local/share/samcode)
 *   state   $XDG_STATE_HOME/samcode        %LOCALAPPDATA%\samcode\state
 *           (~/.local/state/samcode)
 *   logs    <data>/logs                    <data>\logs
 *   cache   <data>/cache                   <data>\cache
 *
 * `SAMCODE_CONFIG_DIR` / `SAMCODE_DATA_DIR` override config / data. When `SAMCODE_DATA_DIR` is set (e.g. `bun run dev`
 * uses `.samcode-dev`), state also moves to `<data>/state`, so development never touches the real install (D11).
 * Relative overrides resolve against the current directory.
 */
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import nodePath from 'node:path';

export interface SamCodePaths {
  config: string;
  data: string;
  state: string;
  logs: string;
  cache: string;
}

export interface PathContext {
  platform?: NodeJS.Platform;
  env?: Record<string, string | undefined>;
  home?: string;
  cwd?: string;
}

const APP = 'samcode';

function pathFor(platform: NodeJS.Platform): nodePath.PlatformPath {
  return platform === 'win32' ? nodePath.win32 : nodePath.posix;
}

function nonEmpty(value: string | undefined): string | undefined {
  return value && value.trim() !== '' ? value : undefined;
}

export function resolvePaths(ctx: PathContext = {}): SamCodePaths {
  const platform = ctx.platform ?? process.platform;
  const env = ctx.env ?? process.env;
  const home = ctx.home ?? homedir();
  const cwd = ctx.cwd ?? process.cwd();
  const p = pathFor(platform);
  const abs = (dir: string): string => p.resolve(cwd, dir);

  const configOverride = nonEmpty(env.SAMCODE_CONFIG_DIR);
  const dataOverride = nonEmpty(env.SAMCODE_DATA_DIR);

  let config: string;
  let data: string;
  let state: string;

  if (platform === 'win32') {
    const roaming = nonEmpty(env.APPDATA) ?? p.join(home, 'AppData', 'Roaming');
    const local = nonEmpty(env.LOCALAPPDATA) ?? p.join(home, 'AppData', 'Local');
    config = p.join(roaming, APP);
    data = p.join(local, APP);
    state = p.join(data, 'state');
  } else {
    config = p.join(nonEmpty(env.XDG_CONFIG_HOME) ?? p.join(home, '.config'), APP);
    data = p.join(nonEmpty(env.XDG_DATA_HOME) ?? p.join(home, '.local', 'share'), APP);
    state = p.join(nonEmpty(env.XDG_STATE_HOME) ?? p.join(home, '.local', 'state'), APP);
  }

  if (configOverride) config = abs(configOverride);
  if (dataOverride) {
    data = abs(dataOverride);
    state = p.join(data, 'state');
  }

  return { config, data, state, logs: p.join(data, 'logs'), cache: p.join(data, 'cache') };
}

/** Readable slug from a folder name: lowercase ASCII letters/digits and dashes, max 24 chars. */
function slugify(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
    .replace(/-+$/g, '');
  return slug || 'root';
}

/**
 * Stable id for a project folder ([S05] §5.1): `<slug>-<first 16 hex of sha256(absolute root)>`.
 * On Windows the path is lower-cased first because the file system is case-insensitive.
 */
export function projectHash(root: string, ctx: Pick<PathContext, 'platform' | 'cwd'> = {}): string {
  const platform = ctx.platform ?? process.platform;
  const p = pathFor(platform);
  let absolute = p.resolve(ctx.cwd ?? process.cwd(), root); // resolve() also drops trailing separators
  if (platform === 'win32') absolute = absolute.toLowerCase();
  const hash = createHash('sha256').update(absolute).digest('hex').slice(0, 16);
  return `${slugify(p.basename(absolute))}-${hash}`;
}

/** `<data>/projects/<project-hash>`: sessions, checkpoints and trust for one project. */
export function projectDataDir(paths: SamCodePaths, root: string, ctx: PathContext = {}): string {
  const p = pathFor(ctx.platform ?? process.platform);
  return p.join(paths.data, 'projects', projectHash(root, ctx));
}
