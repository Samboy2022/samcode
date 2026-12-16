/**
 * SamCode local server entry point ([S14] §2, [S05] §8, Task 7.1).
 * Starts the Hono app on a Node/Bun HTTP server and manages `state/server.json` (0600).
 */
import { serve } from '@hono/node-server';
import type { Hono } from 'hono';
import type { CoreAPI } from '../api/core-api.js';
import { createServerApp, type ServerAppOptions } from './app.js';
import {
  assertHostAllowed,
  generateServerToken,
  isLocalHost,
  removeServerState,
  type ServerState,
  writeServerState,
} from './security.js';

export { createServerApp, type ServerAppOptions } from './app.js';
export { fuzzyScore, searchProjectFiles } from './files.js';
export { buildOpenApiSpec, scalarDocsHtml } from './openapi.js';
export {
  assertHostAllowed,
  extractBearerToken,
  extractHostname,
  generateServerToken,
  isAllowedHostHeader,
  isLocalHost,
  RateLimiter,
  readServerState,
  removeServerState,
  type ServerState,
  serverStatePath,
  timingSafeTokenEqual,
  writeServerState,
} from './security.js';

export interface StartServerOptions {
  api: CoreAPI;
  version: string;
  projectDir: string;
  host?: string;
  port?: number;
  allowRemote?: boolean;
  token?: string;
  corsOrigin?: string;
  dev?: boolean;
  stateDir?: string;
  rateLimitPerSecond?: number;
  heartbeatMs?: number;
  onWarning?: (message: string) => void;
}

export interface RunningServer {
  url: string;
  host: string;
  port: number;
  token: string;
  statePath?: string;
  app: Hono;
  close(): Promise<void>;
}

/** Start the local HTTP + SSE server and persist `state/server.json` (0600) if `stateDir` is set. */
export async function startServer(options: StartServerOptions): Promise<RunningServer> {
  const host = options.host ?? '127.0.0.1';
  const port = options.port ?? 4096;
  const allowRemote = options.allowRemote ?? false;
  assertHostAllowed(host, allowRemote);
  if (!isLocalHost(host)) {
    options.onWarning?.(
      `Binding SamCode server to remote host "${host}". Keep your bearer token secret and prefer TLS/SSH tunneling.`,
    );
  }

  const token = options.token ?? generateServerToken();
  const appOpts: ServerAppOptions = {
    api: options.api,
    token,
    version: options.version,
    projectDir: options.projectDir,
    host,
    ...(options.corsOrigin ? { corsOrigin: options.corsOrigin } : {}),
    ...(options.dev !== undefined ? { dev: options.dev } : {}),
    ...(options.rateLimitPerSecond !== undefined ? { rateLimitPerSecond: options.rateLimitPerSecond } : {}),
    ...(options.heartbeatMs !== undefined ? { heartbeatMs: options.heartbeatMs } : {}),
  };
  const app = createServerApp(appOpts);

  const server = await new Promise<ReturnType<typeof serve>>((resolve, reject) => {
    const srv = serve({ fetch: app.fetch, hostname: host, port }, () => resolve(srv));
    srv.once('error', reject);
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr !== null ? addr.port : port;
  const urlHost = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  const url = `http://${urlHost}:${actualPort}`;

  let statePath: string | undefined;
  if (options.stateDir) {
    const state: ServerState = {
      url,
      host,
      port: actualPort,
      token,
      pid: process.pid,
      startedAt: new Date().toISOString(),
    };
    statePath = writeServerState(options.stateDir, state);
  }

  let closed = false;
  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    if (options.stateDir) {
      removeServerState(options.stateDir, token);
    }
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
      // Force-close idle keep-alive / SSE connections so shutdown doesn't hang.
      if ('closeAllConnections' in server && typeof server.closeAllConnections === 'function') {
        server.closeAllConnections();
      }
    });
  };

  return { url, host, port: actualPort, token, ...(statePath ? { statePath } : {}), app, close };
}
