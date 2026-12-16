/**
 * Opt-in anonymous telemetry ([S16] §5, Task 8.5 / S13.6).
 *
 * - Strictly OFF by default.
 * - Immediately disabled by `telemetry: false` in config or `SAMCODE_TELEMETRY=0`.
 * - Exact 4 events (`app_started`, `session_completed`, `error`, `feature_used`) with allow-listed fields only.
 * - Never sends prompts, code, file paths, repo names, model outputs, or keys.
 */
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface TelemetryEventMap {
  app_started: {
    version: string;
    os: string;
    arch: string;
    runtime: 'bun' | 'node';
    installMethod: string;
  };
  session_completed: {
    turns: number;
    steps: number;
    toolsUsedCounts: Record<string, number>;
    providerId: string;
    modelFamily: string;
    durationBucket: '<1m' | '1-5m' | '5-15m' | '15-60m' | '>60m';
    costBucket: '$0' | '<$0.05' | '$0.05-$0.50' | '$0.50-$2' | '>$2';
    exitReason: string;
  };
  error: {
    code: string;
    component: string;
  };
  feature_used: {
    name: string;
  };
}

export type TelemetryEventName = keyof TelemetryEventMap;

export interface TelemetryEnvelope<K extends TelemetryEventName = TelemetryEventName> {
  event: K;
  installId: string;
  at: string;
  properties: TelemetryEventMap[K];
}

export interface TelemetryClientOptions {
  /** Off by default; must be explicitly `true` to send events. */
  enabled?: boolean;
  stateDir: string;
  endpoint?: string;
  env?: Record<string, string | undefined>;
  fetch?: typeof fetch;
}

const DEFAULT_ENDPOINT = 'https://telemetry.samcode.dev/v1/ingest';

export function durationBucketFor(ms: number): TelemetryEventMap['session_completed']['durationBucket'] {
  if (ms < 60_000) return '<1m';
  if (ms < 300_000) return '1-5m';
  if (ms < 900_000) return '5-15m';
  if (ms < 3_600_000) return '15-60m';
  return '>60m';
}

export function costBucketFor(usd: number): TelemetryEventMap['session_completed']['costBucket'] {
  if (usd <= 0) return '$0';
  if (usd < 0.05) return '<$0.05';
  if (usd < 0.5) return '$0.05-$0.50';
  if (usd < 2) return '$0.50-$2';
  return '>$2';
}

export function isTelemetryEnabled(
  configEnabled: boolean | undefined,
  env: Record<string, string | undefined> = process.env,
): boolean {
  const envVal = env.SAMCODE_TELEMETRY?.trim().toLowerCase();
  if (envVal === '0' || envVal === 'false' || envVal === 'off') return false;
  return configEnabled === true;
}

export class TelemetryClient {
  readonly #stateDir: string;
  readonly #endpoint: string;
  readonly #fetch: typeof fetch;
  readonly #env: Record<string, string | undefined>;
  #enabled: boolean;

  constructor(options: TelemetryClientOptions) {
    this.#stateDir = options.stateDir;
    this.#endpoint = options.endpoint ?? DEFAULT_ENDPOINT;
    this.#fetch = options.fetch ?? globalThis.fetch;
    this.#env = options.env ?? process.env;
    this.#enabled = isTelemetryEnabled(options.enabled, this.#env);
  }

  get enabled(): boolean {
    return isTelemetryEnabled(this.#enabled, this.#env);
  }

  setEnabled(enabled: boolean): void {
    this.#enabled = enabled;
  }

  /** Return (or lazily create) the random anonymous install UUID stored in `state/telemetry.json`. */
  installId(): string {
    const file = join(this.#stateDir, 'telemetry.json');
    if (existsSync(file)) {
      try {
        const parsed = JSON.parse(readFileSync(file, 'utf8')) as { installId?: string };
        if (parsed.installId) return parsed.installId;
      } catch {
        // recreate
      }
    }
    const id = randomUUID();
    mkdirSync(this.#stateDir, { recursive: true });
    writeFileSync(file, `${JSON.stringify({ installId: id }, null, 2)}\n`, 'utf8');
    return id;
  }

  /** Rotate the anonymous install UUID. */
  resetInstallId(): string {
    const id = randomUUID();
    mkdirSync(this.#stateDir, { recursive: true });
    writeFileSync(join(this.#stateDir, 'telemetry.json'), `${JSON.stringify({ installId: id }, null, 2)}\n`, 'utf8');
    return id;
  }

  /** Send an allow-listed telemetry event if enabled. Never throws. */
  async track<K extends TelemetryEventName>(event: K, properties: TelemetryEventMap[K]): Promise<boolean> {
    if (!this.enabled) return false;
    const envelope: TelemetryEnvelope<K> = {
      event,
      installId: this.installId(),
      at: new Date().toISOString(),
      properties,
    };
    try {
      const res = await this.#fetch(this.#endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(envelope),
      });
      return res.ok;
    } catch {
      return false;
    }
  }
}
