/**
 * Local server security controls ([S14] §2, [S05] §8, [S16] T6):
 * - Random bearer token + constant-time comparison
 * - Host-header validation (DNS rebinding protection)
 * - Remote-bind guard (`--allow-remote`)
 * - Per-token rate limiting (default 20 req/s)
 * - `state/server.json` persistence with 0600 permissions
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { SamCodeError } from '../util/errors.js';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

/** Generate a 256-bit random hex bearer token. */
export function generateServerToken(): string {
  return randomBytes(32).toString('hex');
}

/** Whether a bind host refers strictly to the local loopback interface. */
export function isLocalHost(host: string): boolean {
  return LOCAL_HOSTS.has(host.trim().toLowerCase());
}

/**
 * Enforce [S14] §2 / [S05] §8: binding to a non-local host requires explicit `--allow-remote`.
 */
export function assertHostAllowed(host: string, allowRemote: boolean): void {
  if (!isLocalHost(host) && !allowRemote) {
    throw new SamCodeError('CONFIG_INVALID', `Refusing to bind to non-local host "${host}" without --allow-remote.`, {
      hint: 'Use --host 127.0.0.1 (default) or pass --allow-remote to expose the server.',
    });
  }
}

/**
 * Parse the hostname out of an HTTP `Host` header (handles IPv4, domain, `[IPv6]`, optional `:port`).
 * Returns `undefined` if malformed or empty.
 */
export function extractHostname(hostHeader: string | undefined): string | undefined {
  if (!hostHeader) return undefined;
  const trimmed = hostHeader.trim().toLowerCase();
  if (!trimmed || /\s/.test(trimmed) || trimmed.includes('/') || trimmed.includes('@')) return undefined;
  if (trimmed.startsWith('[')) {
    const close = trimmed.indexOf(']');
    if (close === -1) return undefined;
    const rest = trimmed.slice(close + 1);
    if (rest && !/^:\d+$/.test(rest)) return undefined;
    return trimmed.slice(1, close);
  }
  const colon = trimmed.indexOf(':');
  if (colon === -1) return trimmed;
  // Multiple colons without brackets is not a valid Host header
  if (trimmed.indexOf(':', colon + 1) !== -1) return undefined;
  const port = trimmed.slice(colon + 1);
  if (!/^\d+$/.test(port)) return undefined;
  return trimmed.slice(0, colon);
}

/**
 * DNS-rebinding protection ([S16] T6):
 * When bound to a local loopback host, only loopback `Host` headers are permitted.
 * When bound remotely, the configured bind host (or any valid host if `0.0.0.0` / `::`) is permitted.
 */
export function isAllowedHostHeader(hostHeader: string | undefined, boundHost: string): boolean {
  const hostname = extractHostname(hostHeader);
  if (!hostname) return false;
  if (isLocalHost(boundHost)) {
    return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1';
  }
  const normalizedBind = boundHost
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  if (normalizedBind === '0.0.0.0' || normalizedBind === '::') return true;
  return hostname === normalizedBind || hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1';
}

/** Constant-time token comparison to avoid timing side channels. */
export function timingSafeTokenEqual(expected: string, actual: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(actual, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** Extract Bearer token from an `Authorization` header. */
export function extractBearerToken(authHeader: string | undefined): string | undefined {
  if (!authHeader) return undefined;
  const match = /^Bearer\s+(\S+)$/i.exec(authHeader.trim());
  return match?.[1];
}

/** Sliding-window rate limiter (default 20 req/s per token, [S14] §2). */
export class RateLimiter {
  readonly #maxPerWindow: number;
  readonly #windowMs: number;
  readonly #now: () => number;
  readonly #hits = new Map<string, number[]>();

  constructor(options: { maxPerSecond?: number; windowMs?: number; now?: () => number } = {}) {
    this.#maxPerWindow = options.maxPerSecond ?? 20;
    this.#windowMs = options.windowMs ?? 1000;
    this.#now = options.now ?? (() => Date.now());
  }

  /** Returns `true` if the request is allowed, `false` if rate-limited. */
  allow(key: string): boolean {
    if (this.#maxPerWindow <= 0) return true;
    const now = this.#now();
    const cutoff = now - this.#windowMs;
    const list = this.#hits.get(key) ?? [];
    const recent = list.filter((ts) => ts > cutoff);
    if (recent.length >= this.#maxPerWindow) {
      this.#hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.#hits.set(key, recent);
    return true;
  }
}

export interface ServerState {
  url: string;
  host: string;
  port: number;
  token: string;
  pid: number;
  startedAt: string;
}

export function serverStatePath(stateDir: string): string {
  return join(stateDir, 'server.json');
}

/** Write `state/server.json` atomically with `0600` permissions ([S05] §8). */
export function writeServerState(stateDir: string, state: ServerState): string {
  const file = serverStatePath(stateDir);
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  if (process.platform !== 'win32') {
    chmodSync(tmp, 0o600);
  }
  renameSync(tmp, file);
  if (process.platform !== 'win32') {
    chmodSync(file, 0o600);
  }
  return file;
}

/** Read `state/server.json` if present and valid. */
export function readServerState(stateDir: string): ServerState | undefined {
  const file = serverStatePath(stateDir);
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as ServerState;
  } catch {
    return undefined;
  }
}

/** Remove `state/server.json` if it matches this server's token (avoids deleting a newer server's file). */
export function removeServerState(stateDir: string, token?: string): void {
  const file = serverStatePath(stateDir);
  if (!existsSync(file)) return;
  if (token !== undefined) {
    const current = readServerState(stateDir);
    if (current && current.token !== token) return;
  }
  rmSync(file, { force: true });
}
