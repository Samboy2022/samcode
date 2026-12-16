/**
 * Spawns a local `samcode serve` process for `createSamCodeClient({ spawn: true })` ([S14] §3, Task 7.2).
 */
import { type ChildProcess, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';

export interface SpawnServerOptions {
  /** Executable to spawn (default `'samcode'`). */
  command?: string;
  /** Arguments placed before `serve ...` (e.g. `['packages/cli/src/index.ts']` when spawning via `bun`). */
  args?: string[];
  /** Working directory for the spawned server (default `process.cwd()`). */
  cwd?: string;
  /** Extra environment variables for the spawned server. */
  env?: Record<string, string | undefined>;
  /** Default model ref (`-m`). */
  model?: string;
  /** Port to bind (default `0` for an ephemeral free port). */
  port?: number;
  /** Explicit bearer token (random 256-bit hex if omitted). */
  token?: string;
  /** Maximum time to wait for server startup in ms (default `15_000`). */
  startupTimeoutMs?: number;
}

export interface SpawnedServer {
  url: string;
  token: string;
  process: ChildProcess;
  close(): Promise<void>;
}

const LISTENING_RE = /listening on (https?:\/\/\S+)/i;

/** Spawn a local `samcode serve` instance and wait until it prints its listening URL. */
export async function spawnLocalServer(options: SpawnServerOptions = {}): Promise<SpawnedServer> {
  const command = options.command ?? 'samcode';
  const token = options.token ?? randomBytes(32).toString('hex');
  const port = options.port ?? 0;
  const serveArgs = [...(options.args ?? []), 'serve', '--host', '127.0.0.1', '--port', String(port)];
  if (options.model) {
    serveArgs.push('--model', options.model);
  }

  const child = spawn(command, serveArgs, {
    cwd: options.cwd ?? process.cwd(),
    env: {
      ...process.env,
      ...options.env,
      // Pass bearer token via environment so it does not appear in process arguments.
      SAMCODE_SERVER_TOKEN: token,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const timeoutMs = options.startupTimeoutMs ?? 15_000;
  let stderr = '';
  let stdout = '';

  const url = await new Promise<string>((resolve, reject) => {
    let settled = false;
    const finish = (err?: Error, foundUrl?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) {
        child.kill('SIGTERM');
        reject(err);
      } else if (foundUrl) {
        resolve(foundUrl);
      }
    };

    const timer = setTimeout(() => {
      finish(new Error(`Timed out after ${timeoutMs}ms waiting for samcode serve to start.\n${stderr || stdout}`));
    }, timeoutMs);

    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      stdout += chunk;
      const match = LISTENING_RE.exec(stdout);
      if (match?.[1]) {
        finish(undefined, match[1]);
      }
    });

    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      stderr += chunk;
    });

    child.once('error', (err) => finish(err));
    child.once('exit', (code, signal) => {
      finish(
        new Error(
          `samcode serve exited before listening (code=${code ?? 'null'}, signal=${signal ?? 'null'}).\n${stderr || stdout}`,
        ),
      );
    });
  });

  let closed = false;
  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    if (child.exitCode !== null || child.killed) return;
    await new Promise<void>((resolve) => {
      const killTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // already gone
        }
      }, 3_000);
      killTimer.unref?.();
      child.once('exit', () => {
        clearTimeout(killTimer);
        resolve();
      });
      child.kill('SIGTERM');
    });
  };

  return { url, token, process: child, close };
}
