import pkg from '../package.json' with { type: 'json' };

/** Injected at build time with `--define SAMCODE_VERSION='"x.y.z"'` ([S06] §4). Undefined when run from source. */
declare const SAMCODE_VERSION: string | undefined;

export function samcodeVersion(): string {
  return typeof SAMCODE_VERSION === 'string' && SAMCODE_VERSION !== '' ? SAMCODE_VERSION : pkg.version;
}

/** `darwin` | `linux` | `windows` | … ; same names as the binary targets in [S06] §4. */
export function osName(platform: NodeJS.Platform = process.platform): string {
  return platform === 'win32' ? 'windows' : platform;
}

export function runtimeName(): string {
  const bun = (globalThis as { Bun?: { version: string } }).Bun;
  return bun ? `bun ${bun.version}` : `node ${process.versions.node}`;
}

/** `x.y.z (<os>-<arch>, <runtime>)`, e.g. `1.0.0 (darwin-arm64, bun 1.4.2)` ([S04] S1.2 AC1). */
export function versionString(): string {
  return `${samcodeVersion()} (${osName()}-${process.arch}, ${runtimeName()})`;
}
