/**
 * `samcode serve` ([S14] §2, [S05] §8, Task 7.1): starts the local HTTP + SSE server backed by CoreAPI.
 */
import { type ModelRef, type RunningServer, SamCodeError, startServer } from '@samcode-code/core';
import type { CliContext } from '../core.js';
import { buildSessionCore, findProjectRoot } from '../session-core.js';
import { versionString } from '../version.js';

export interface ServeIO {
  out: (text: string) => void;
  err: (text: string) => void;
}

export interface ServeOptions {
  port?: string;
  host?: string;
  allowRemote?: boolean;
  token?: string;
  cors?: string;
  dev?: boolean;
  model?: string;
  /** Internal: resolves immediately after starting instead of waiting for SIGINT/SIGTERM (used in tests). */
  signal?: AbortSignal;
}

export async function serveCommand(
  opts: ServeOptions,
  ctx: CliContext,
  io: ServeIO,
  onStarted?: (server: RunningServer) => void,
): Promise<number> {
  const port = opts.port !== undefined ? Number(opts.port) : 4096;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new SamCodeError('CONFIG_INVALID', `Invalid --port "${opts.port}".`, {
      hint: 'Pass an integer between 0 and 65535.',
    });
  }
  const host = opts.host ?? '127.0.0.1';
  const projectDir = findProjectRoot(ctx.cwd);
  const core = buildSessionCore(ctx, {
    projectDir,
    interactive: true,
    ...(opts.model ? { flags: { model: opts.model as ModelRef } } : {}),
  });

  const token = opts.token ?? ctx.env.SAMCODE_SERVER_TOKEN;
  const server = await startServer({
    api: core.client,
    version: versionString(),
    projectDir,
    host,
    port,
    allowRemote: Boolean(opts.allowRemote),
    ...(token ? { token } : {}),
    ...(opts.cors ? { corsOrigin: opts.cors } : {}),
    dev: Boolean(opts.dev),
    stateDir: core.paths.state,
    onWarning: (msg) => io.err(`warning: ${msg}\n`),
  });

  io.out(`SamCode server listening on ${server.url}\n`);
  if (server.statePath) {
    io.out(`Token written to ${server.statePath} (mode 0600)\n`);
  }
  if (opts.dev) {
    io.out(`API docs available at ${server.url}/docs\n`);
  }
  onStarted?.(server);

  await new Promise<void>((resolve) => {
    const done = () => {
      process.off('SIGINT', done);
      process.off('SIGTERM', done);
      opts.signal?.removeEventListener('abort', done);
      resolve();
    };
    if (opts.signal?.aborted) {
      done();
      return;
    }
    opts.signal?.addEventListener('abort', done, { once: true });
    process.on('SIGINT', done);
    process.on('SIGTERM', done);
  });

  await server.close();
  await core.mcp.closeAll().catch(() => {});
  core.sessions.close();
  return 0;
}
