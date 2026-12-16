/**
 * Environment block for the system prompt ([S07] §3 item 5, [S13] §6, [S16] T4):
 * OS, shell, cwd, git branch + ahead/behind + short status (max 30 files), date,
 * and project file tree (top 3 levels, ≤ 300 entries, deepest folders with their file counts,
 * respecting `.gitignore` and the config `ignore` list).
 * Secret env vars matching `KEY|TOKEN|SECRET|PASSWORD` are stripped.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolveShell, type ShellConfig } from '../tool/bash/shell.js';
import { walk } from '../tool/shared/walk.js';

const execFileAsync = promisify(execFile);

export const SECRET_ENV_PATTERN = /KEY|TOKEN|SECRET|PASSWORD/i;
export const MAX_GIT_STATUS_FILES = 30;
export const MAX_TREE_ENTRIES = 300;
export const MAX_TREE_DEPTH = 2; // 0 = root children, 2 = three levels
/** Entries scanned below the shown levels to count files per folder. */
const COUNT_SCAN_LIMIT = 6000;

export interface EnvironmentOptions {
  cwd: string;
  platform?: NodeJS.Platform;
  env?: Readonly<Record<string, string | undefined>>;
  shell?: ShellConfig;
  ignore?: readonly string[];
  now?: Date;
  signal?: AbortSignal;
}

export interface GitSummary {
  branch: string;
  ahead?: number;
  behind?: number;
  files: string[];
  truncated: number;
}

/** Strip environment variables whose names look like secrets ([S16] T4). */
export function stripSecretEnv(env: Readonly<Record<string, string | undefined>>): Record<string, string> {
  const safe: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) continue;
    if (SECRET_ENV_PATTERN.test(k)) continue;
    safe[k] = v;
  }
  return safe;
}

/** Parse `git status --porcelain=v2 --branch` output into a short summary (max 30 files). */
export function parseGitStatusV2(stdout: string, maxFiles = MAX_GIT_STATUS_FILES): GitSummary | undefined {
  let branch = '';
  let ahead: number | undefined;
  let behind: number | undefined;
  const allFiles: string[] = [];

  for (const raw of stdout.split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (!line) continue;
    if (line.startsWith('# branch.head ')) {
      branch = line.slice('# branch.head '.length).trim();
    } else if (line.startsWith('# branch.ab ')) {
      const m = /\+(\d+)\s+-(\d+)/.exec(line);
      if (m) {
        ahead = Number(m[1]);
        behind = Number(m[2]);
      }
    } else if (line.startsWith('1 ') || line.startsWith('2 ')) {
      // Porcelain v2 ordinary/rename entry: `1 XY sub mH mI mW hH hI path`
      const parts = line.split(' ');
      const xy = parts[1] ?? '';
      const pathPart = line.startsWith('2 ') ? parts.slice(9).join(' ') : parts.slice(8).join(' ');
      if (pathPart) allFiles.push(`${xy} ${pathPart}`);
    } else if (line.startsWith('? ')) {
      allFiles.push(`?? ${line.slice(2)}`);
    } else if (line.startsWith('u ')) {
      const parts = line.split(' ');
      const pathPart = parts.slice(10).join(' ');
      if (pathPart) allFiles.push(`UU ${pathPart}`);
    }
  }
  if (!branch) return undefined;
  const files = allFiles.slice(0, maxFiles);
  const truncated = Math.max(0, allFiles.length - files.length);
  return {
    branch,
    ...(ahead !== undefined ? { ahead } : {}),
    ...(behind !== undefined ? { behind } : {}),
    files,
    truncated,
  };
}

export async function readGitSummary(cwd: string, signal?: AbortSignal): Promise<GitSummary | undefined> {
  try {
    const { stdout } = await execFileAsync('git', ['status', '--porcelain=v2', '--branch'], {
      cwd,
      timeout: 500,
      maxBuffer: 512 * 1024,
      env: { ...stripSecretEnv(process.env), GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' },
      ...(signal ? { signal } : {}),
    });
    return parseGitStatusV2(stdout);
  } catch {
    return undefined;
  }
}

export async function buildFileTree(
  cwd: string,
  options: { ignore?: readonly string[]; signal?: AbortSignal } = {},
): Promise<{ entries: string[]; truncated: boolean }> {
  const opts = {
    ...(options.ignore ? { ignore: options.ignore } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  };
  // The shown levels get their own shallow walk, so a huge folder cannot crowd out the others.
  const shown: { path: string; dir: boolean; depth: number }[] = [];
  let truncated = false;
  for await (const entry of walk(cwd, { ...opts, maxDepth: MAX_TREE_DEPTH, limit: MAX_TREE_ENTRIES + 1 })) {
    if (shown.length >= MAX_TREE_ENTRIES) {
      truncated = true;
      break;
    }
    shown.push(entry);
  }
  // A bounded deeper walk only counts files under each deepest shown folder.
  const counts = new Map<string, number>();
  let scanned = 0;
  for await (const entry of walk(cwd, { ...opts, limit: COUNT_SCAN_LIMIT })) {
    scanned++;
    if (entry.dir || entry.depth <= MAX_TREE_DEPTH) continue;
    const folder = entry.path
      .split('/')
      .slice(0, MAX_TREE_DEPTH + 1)
      .join('/');
    counts.set(folder, (counts.get(folder) ?? 0) + 1);
  }
  const partial = scanned >= COUNT_SCAN_LIMIT ? '+' : '';
  const entries = shown.map((e) => {
    if (!e.dir) return e.path;
    const n = e.depth === MAX_TREE_DEPTH ? counts.get(e.path) : undefined;
    return n ? `${e.path}/ (${n}${partial} files)` : `${e.path}/`;
  });
  return { entries, truncated };
}

/** Build the volatile Environment block for `ContextBuilder` ([S07] §3 item 5). */
export async function buildEnvironmentBlock(options: EnvironmentOptions): Promise<string> {
  const platform = options.platform ?? process.platform;
  const safeEnv = stripSecretEnv(options.env ?? process.env);
  const shell = resolveShell(options.shell, safeEnv, platform);
  const date = (options.now ?? new Date()).toISOString().slice(0, 10);

  const [git, tree] = await Promise.all([
    readGitSummary(options.cwd, options.signal),
    buildFileTree(options.cwd, {
      ...(options.ignore ? { ignore: options.ignore } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
    }),
  ]);

  const lines: string[] = [
    '## Environment',
    `- OS: ${platform}`,
    `- Shell: ${shell.file} (${shell.kind})`,
    `- Working directory: ${options.cwd}`,
    `- Date: ${date}`,
  ];

  if (git) {
    const ab =
      git.ahead !== undefined || git.behind !== undefined
        ? ` (ahead ${git.ahead ?? 0}, behind ${git.behind ?? 0})`
        : '';
    lines.push(`- Git branch: ${git.branch}${ab}`);
    if (git.files.length === 0) {
      lines.push('- Git status: clean');
    } else {
      lines.push('- Git status:');
      for (const f of git.files) lines.push(`  ${f}`);
      if (git.truncated > 0) lines.push(`  … (+${git.truncated} more files)`);
    }
  }

  if (tree.entries.length > 0) {
    lines.push('- Project files (top 3 levels):');
    for (const e of tree.entries) lines.push(`  ${e}`);
    if (tree.truncated) lines.push(`  … (truncated at ${MAX_TREE_ENTRIES} entries)`);
  }

  return lines.join('\n');
}
