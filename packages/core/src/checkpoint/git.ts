/** Runs git against the shadow repo ([S08] §4): `GIT_DIR` = shadow, `GIT_WORK_TREE` = project. */
import { execFile, spawnSync } from 'node:child_process';

export interface GitResult {
  code: number;
  stdout: Buffer;
  stderr: string;
}

/** Settings that keep the user's global git config from changing what we store or running hooks. */
const SAFE_CONFIG = [
  '-c',
  'core.autocrlf=false',
  '-c',
  'core.safecrlf=false',
  '-c',
  'core.fsmonitor=false',
  '-c',
  'core.quotepath=off',
  '-c',
  'core.longpaths=true',
  '-c',
  'core.hooksPath=',
  '-c',
  'gc.auto=0',
  '-c',
  'maintenance.auto=false',
];

export class ShadowGit {
  readonly #bin: string;
  readonly #env: NodeJS.ProcessEnv;

  constructor(bin: string, gitDir: string, workTree: string) {
    this.#bin = bin;
    const env: NodeJS.ProcessEnv = { ...process.env };
    for (const k of Object.keys(env)) if (k.startsWith('GIT_')) delete env[k];
    this.#env = {
      ...env,
      GIT_DIR: gitDir,
      GIT_WORK_TREE: workTree,
      GIT_TERMINAL_PROMPT: '0',
      GIT_CONFIG_NOSYSTEM: '1',
      LC_ALL: 'C',
    };
  }

  /** `git init --bare` (git refuses GIT_WORK_TREE here). */
  init(): Promise<Buffer> {
    const { GIT_WORK_TREE: _wt, ...env } = this.#env;
    return this.ok(['init', '--bare', '--quiet'], undefined, env);
  }

  run(args: string[], input?: string | Buffer, env: NodeJS.ProcessEnv = this.#env): Promise<GitResult> {
    return new Promise((resolve, reject) => {
      const child = execFile(
        this.#bin,
        [...SAFE_CONFIG, '--literal-pathspecs', ...args],
        { env, encoding: 'buffer', maxBuffer: 256 * 1024 * 1024, windowsHide: true },
        (err, stdout, stderr) => {
          const code = err
            ? typeof (err as { code?: unknown }).code === 'number'
              ? (err as { code: number }).code
              : -1
            : 0;
          if (code === -1) return reject(err);
          resolve({ code, stdout, stderr: stderr.toString('utf8') });
        },
      );
      if (input !== undefined) child.stdin?.end(input);
      else child.stdin?.end();
    });
  }

  /** Like `run`, but a non-zero exit throws with git's message. */
  async ok(args: string[], input?: string | Buffer, env?: NodeJS.ProcessEnv): Promise<Buffer> {
    const r = await this.run(args, input, env);
    if (r.code !== 0) throw new Error(`git ${args[0]} failed (${r.code}): ${r.stderr.trim()}`);
    return r.stdout;
  }
}

/** The git binary to use, or undefined when git is not installed (then the store copies files). */
export function findGit(candidate = 'git'): string | undefined {
  try {
    const r = spawnSync(candidate, ['--version'], { encoding: 'utf8', windowsHide: true });
    return r.status === 0 && /^git version/.test(r.stdout) ? candidate : undefined;
  } catch {
    return undefined;
  }
}

export const nul = (paths: readonly string[]): string => paths.map((p) => `${p}\0`).join('');
