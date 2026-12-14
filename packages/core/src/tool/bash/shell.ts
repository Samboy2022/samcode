/**
 * Which shell runs `bash` commands ([S08] §2.2, [S10] §2 `shell`) and how a command is wrapped so the
 * working directory it ends in is saved to a file (persistent cwd, D25) without changing its exit code.
 */
import { existsSync } from 'node:fs';
import { basename, delimiter, join } from 'node:path';

export interface ShellConfig {
  /** `auto` ($SHELL if POSIX-compatible, else bash, else sh) or a path. */
  unix?: string;
  windows?: 'pwsh' | 'powershell' | 'git-bash' | 'cmd';
}

export type ShellKind = 'posix' | 'git-bash' | 'pwsh' | 'cmd';

export interface Shell {
  kind: ShellKind;
  file: string;
  /** Arguments to run `script`. */
  args(script: string): string[];
  /** `script` that runs `command`, then writes the final working directory to `cwdFile`. */
  wrap(command: string, cwdFile: string): string;
  /** cmd.exe needs verbatim arguments. */
  verbatim?: boolean;
}

/** Shells whose syntax our POSIX wrapper works in. */
const POSIX = new Set(['bash', 'zsh', 'sh', 'dash', 'ksh', 'mksh', 'ash', 'busybox']);

const sq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

function posix(file: string, kind: 'posix' | 'git-bash'): Shell {
  const pwd = kind === 'git-bash' ? '(pwd -W 2>/dev/null || pwd)' : 'pwd';
  return {
    kind,
    file,
    args: (script) => ['-c', script],
    // The newline before `__samcode_ec` ends a trailing comment or here-doc in the command.
    wrap: (command, cwdFile) => `${command}\n__samcode_ec=$?\n${pwd} > ${sq(cwdFile)} 2>/dev/null\nexit $__samcode_ec`,
  };
}

function onPath(name: string, env: Readonly<Record<string, string | undefined>>, windows: boolean): string | undefined {
  const exts = windows ? ['.exe', '.cmd', ''] : [''];
  for (const dir of (env.PATH ?? env.Path ?? '').split(windows ? ';' : delimiter)) {
    if (!dir) continue;
    for (const ext of exts) if (existsSync(join(dir, name + ext))) return join(dir, name + ext);
  }
  return undefined;
}

export function resolveShell(
  config: ShellConfig = {},
  env: Readonly<Record<string, string | undefined>> = process.env,
  platform: NodeJS.Platform = process.platform,
): Shell {
  if (platform !== 'win32') {
    const wanted = config.unix && config.unix !== 'auto' ? config.unix : env.SHELL;
    if (wanted && POSIX.has(basename(wanted)) && existsSync(wanted)) return posix(wanted, 'posix');
    if (config.unix && config.unix !== 'auto' && existsSync(config.unix)) return posix(config.unix, 'posix');
    return posix(existsSync('/bin/bash') ? '/bin/bash' : '/bin/sh', 'posix');
  }
  const choice = config.windows ?? 'pwsh';
  if (choice === 'git-bash') {
    const candidates = [
      join(env.ProgramFiles ?? 'C:\\Program Files', 'Git', 'bin', 'bash.exe'),
      join(env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Git', 'bin', 'bash.exe'),
    ];
    const found = candidates.find((c) => existsSync(c)) ?? onPath('bash', env, true);
    if (found) return posix(found, 'git-bash');
  }
  if (choice === 'cmd') {
    return {
      kind: 'cmd',
      file: env.ComSpec ?? 'cmd.exe',
      args: (script) => ['/d', '/s', '/c', `"${script}"`],
      // cmd has no reliable way to keep the exit code and save the folder; cwd does not persist.
      wrap: (command) => command,
      verbatim: true,
    };
  }
  const ps = (choice === 'pwsh' || choice === 'git-bash' ? onPath('pwsh', env, true) : undefined) ?? 'powershell.exe';
  return {
    kind: 'pwsh',
    file: ps,
    args: (script) => ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script],
    wrap: (command, cwdFile) =>
      `${command}\n$__ok = $?; $__ec = $LASTEXITCODE\n(Get-Location).ProviderPath | Set-Content -NoNewline -Encoding utf8 -LiteralPath '${cwdFile.replace(/'/g, "''")}'\nif ($__ec) { exit $__ec } elseif (-not $__ok) { exit 1 }`,
  };
}

/** Non-interactive environment ([S08] §2.2): nothing waits for a pager, editor or prompt. */
export function commandEnv(base: Readonly<Record<string, string | undefined>> = process.env): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(base)) if (v !== undefined) env[k] = v;
  return {
    ...env,
    CI: '1',
    GIT_PAGER: 'cat',
    PAGER: 'cat',
    GIT_EDITOR: 'true',
    npm_config_yes: 'true',
    GIT_TERMINAL_PROMPT: '0',
  };
}
