/**
 * `ConfigService` ([S04] S7.3, [S05] §4): loads every config layer of [S10] §1, merges them, applies
 * folder trust ([S16] §3), writes scoped edits and hot-reloads on file changes (`config.changed`).
 *
 * Invalid files: in `strict` mode (headless commands) the first error throws. Otherwise the file
 * keeps its last valid content (or counts as empty at startup) and the error is listed in `errors`
 * and published as an `error` event, so the TUI can show a banner and keep working (S7.3 AC2).
 */
import { join } from 'node:path';
import type { ConfigScope } from '../api/types.js';
import type { EventBus } from '../bus/bus.js';
import { LOCAL_CONFIG } from '../permission/project-rules.js';
import { layerRules, type RuleLayer } from '../permission/rules.js';
import { SamCodeError } from '../util/errors.js';
import { configFileFor, PROJECT_CONFIG_FILES, writeConfigEdits } from './edit.js';
import { CONFIG_DEFAULTS, type ConfigLayerName, envConfig, managedConfigPath } from './layers.js';
import { readConfigFile, validateConfig } from './loader.js';
import { changedKeys, getPath, leafPaths, mergeLayers, restrictProjectConfig } from './merge.js';
import type { SamCodeConfig } from './schema.js';
import { watchFiles } from './watch.js';

export interface ConfigServiceOptions {
  /** `~/.config/samcode` (resolved paths). */
  configDir: string;
  /** Project root; no project layers when omitted. */
  projectDir?: string;
  env?: Readonly<Record<string, string | undefined>>;
  /** Layer 2: values from command-line flags (`-m` → `{ model }`). */
  flags?: SamCodeConfig;
  /** `--config <file>`; `SAMCODE_CONFIG` is read from `env`. Both sit in layer 3, below the variables. */
  extraFile?: string;
  /** Is the project folder trusted ([S08] §3.5)? Untrusted project layers are restricted. Default false. */
  trusted?: boolean;
  /** Managed file location; `false` turns the layer off (tests). Default per OS ([S10] §1). */
  managedPath?: string | false;
  /** Throw on the first invalid file instead of keeping the last valid config. */
  strict?: boolean;
  /** Receives `config.changed` and `error` events. */
  bus?: EventBus;
}

/** One loaded layer. `config` is what takes part in the merge; `raw` is the file before restriction. */
export interface ConfigLayer {
  name: ConfigLayerName;
  config: SamCodeConfig;
  raw: SamCodeConfig;
  /** Files the layer came from. */
  files: string[];
  /** Keys left out because the folder is untrusted. */
  dropped: string[];
}

interface FileSpec {
  layer: ConfigLayerName;
  file: string;
  restricted: boolean;
}

export class ConfigService {
  readonly #o: ConfigServiceOptions;
  #layers: ConfigLayer[] = [];
  #resolved: SamCodeConfig = {};
  #errors: SamCodeError[] = [];
  #warnings: string[] = [];
  /** Last valid content per file, kept when the file turns invalid. */
  readonly #lastValid = new Map<string, SamCodeConfig>();
  #trusted: boolean;

  constructor(o: ConfigServiceOptions) {
    this.#o = o;
    this.#trusted = o.trusted ?? false;
    this.load();
  }

  /** The merged config (all layers + defaults). */
  get(): SamCodeConfig {
    return this.#resolved;
  }

  /** Value at a dotted key in the merged config. */
  value(key: string): unknown {
    return getPath(this.#resolved, key);
  }

  /** Loaded layers, highest precedence first. */
  layers(): readonly ConfigLayer[] {
    return this.#layers;
  }

  /** Files that currently fail to load (the config uses their last valid content). */
  get errors(): readonly SamCodeError[] {
    return this.#errors;
  }

  get warnings(): readonly string[] {
    return this.#warnings;
  }

  get projectDir(): string | undefined {
    return this.#o.projectDir;
  }

  get trusted(): boolean {
    return this.#trusted;
  }

  /** Dotted keys set by the managed layer: shown with 🔒 and refused by `set` ([S10] §6). */
  lockedKeys(): string[] {
    const managed = this.#layers.find((l) => l.name === 'managed');
    return managed ? leafPaths(managed.config) : [];
  }

  isLocked(key: string): boolean {
    return this.lockedKeys().some((k) => k === key || k.startsWith(`${key}.`) || key.startsWith(`${k}.`));
  }

  /** Re-apply trust after the user decides ([S08] §3.5). */
  setTrusted(trusted: boolean): void {
    if (trusted === this.#trusted) return;
    this.#trusted = trusted;
    this.reload();
  }

  /** The file a scope writes to. */
  fileFor(scope: ConfigScope): string {
    if (scope !== 'user' && this.#o.projectDir === undefined) {
      throw new SamCodeError('CONFIG_INVALID', `There is no project here for the "${scope}" scope.`);
    }
    return configFileFor(scope, { configDir: this.#o.configDir, projectDir: this.#o.projectDir ?? '' });
  }

  /** Set a dotted key in one scope's file (comments kept), then reload. */
  set(scope: ConfigScope, key: string, value: unknown): void {
    this.#write(scope, [[key, value]]);
  }

  /** Remove a dotted key from one scope's file, then reload. */
  unset(scope: ConfigScope, key: string): void {
    this.#write(scope, [[key, undefined]]);
  }

  /** `CoreAPI.updateConfig`: each top-level key of `patch` replaced (`undefined` removes it). */
  update(scope: ConfigScope, patch: Record<string, unknown>): void {
    this.#write(scope, Object.entries(patch));
  }

  #write(scope: ConfigScope, edits: [string, unknown][]): void {
    const locked = edits.map(([k]) => k).filter((k) => this.isLocked(k));
    if (locked.length > 0) {
      throw new SamCodeError(
        'CONFIG_LOCKED',
        `${locked.join(', ')} is set by your organisation and cannot be changed.`,
        {
          hint: `Managed settings live in ${this.#managedPath() || 'the managed config file'}.`,
        },
      );
    }
    writeConfigEdits(this.fileFor(scope), edits, {
      scope,
      ...(this.#o.projectDir !== undefined ? { projectDir: this.#o.projectDir } : {}),
    });
    this.reload();
  }

  /** Permission rule layers for `RulePermissionEngine` (untrusted project layers are restricted). */
  ruleLayers(): RuleLayer[] {
    const out: RuleLayer[] = [];
    for (const l of this.#layers) {
      const name = l.name === 'env' ? 'flags' : l.name;
      if (name !== 'managed' && name !== 'flags' && name !== 'projectLocal' && name !== 'project' && name !== 'user') {
        continue;
      }
      const restricted = (name === 'project' || name === 'projectLocal') && !this.#trusted;
      const rules = layerRules(l.raw);
      if (Object.keys(rules).length === 0) continue;
      out.push({ name, rules, source: l.files.join(', ') || l.name, ...(restricted ? { restricted: true } : {}) });
    }
    return out;
  }

  /** Files that feed the config (existing or not), for watching and `samcode config path`. */
  files(): FileSpec[] {
    const env = this.#o.env ?? {};
    const out: FileSpec[] = [];
    const managed = this.#managedPath();
    if (managed) out.push({ layer: 'managed', file: managed, restricted: false });
    if (this.#o.extraFile) out.push({ layer: 'env', file: this.#o.extraFile, restricted: false });
    if (env.SAMCODE_CONFIG?.trim()) out.push({ layer: 'env', file: env.SAMCODE_CONFIG.trim(), restricted: false });
    const project = this.#o.projectDir;
    if (project !== undefined) {
      const restricted = !this.#trusted;
      out.push({ layer: 'projectLocal', file: join(project, LOCAL_CONFIG), restricted });
      // Highest first: .samcode/config.jsonc over samcode.jsonc.
      for (const rel of [...PROJECT_CONFIG_FILES].reverse())
        out.push({ layer: 'project', file: join(project, rel), restricted });
    }
    out.push({ layer: 'user', file: join(this.#o.configDir, 'config.jsonc'), restricted: false });
    out.push({ layer: 'user', file: join(this.#o.configDir, 'config.json'), restricted: false });
    return out;
  }

  #managedPath(): string | undefined {
    if (this.#o.managedPath === false) return undefined;
    return this.#o.managedPath ?? managedConfigPath(process.platform, this.#o.env ?? process.env);
  }

  /** Read every layer. Called by the constructor; `reload()` also reports what changed. */
  load(): void {
    const env = this.#o.env ?? {};
    const errors: SamCodeError[] = [];
    const warnings: string[] = [];
    const byLayer = new Map<ConfigLayerName, ConfigLayer>();
    const add = (
      name: ConfigLayerName,
      config: SamCodeConfig,
      raw: SamCodeConfig,
      file?: string,
      dropped: string[] = [],
    ) => {
      const prev = byLayer.get(name);
      // Files are visited highest first, so earlier content wins inside one layer.
      const merged = prev ? mergeLayers([config, prev.config]) : config;
      const mergedRaw = prev ? mergeLayers([raw, prev.raw]) : raw;
      byLayer.set(name, {
        name,
        config: merged,
        raw: mergedRaw,
        files: [...(prev?.files ?? []), ...(file ? [file] : [])],
        dropped: [...(prev?.dropped ?? []), ...dropped],
      });
    };
    const guard = <T>(fn: () => T): T | undefined => {
      try {
        return fn();
      } catch (err) {
        const e = err instanceof SamCodeError ? err : new SamCodeError('CONFIG_INVALID', String(err), { cause: err });
        if (this.#o.strict) throw e;
        errors.push(e);
        return undefined;
      }
    };

    if (this.#o.flags) {
      const flags = guard(() => validateConfig(this.#o.flags, 'command-line flags'));
      if (flags) add('flags', flags, flags);
    }
    const envVars = guard(() => envConfig(env));
    if (envVars && Object.keys(envVars).length > 0) add('env', envVars, envVars);

    let userSeen = false;
    for (const spec of this.files()) {
      if (spec.layer === 'user' && userSeen) continue; // config.jsonc wins over config.json
      const loaded = guard(() => readConfigFile(spec.file, { env }));
      let raw: SamCodeConfig | undefined;
      if (loaded === undefined) {
        // Missing (undefined, no error) or invalid: an invalid file keeps its last valid content.
        const failed = errors.some((e) => e.message.startsWith(spec.file));
        raw = failed ? this.#lastValid.get(spec.file) : undefined;
        if (!failed) this.#lastValid.delete(spec.file);
        if (raw === undefined && !failed) continue;
        if (raw === undefined) raw = {};
      } else {
        raw = loaded.config;
        warnings.push(...loaded.warnings);
        this.#lastValid.set(spec.file, raw);
      }
      if (spec.layer === 'user') userSeen = true;
      if (spec.restricted) {
        const { config, dropped } = restrictProjectConfig(raw);
        if (dropped.length > 0) {
          warnings.push(`${spec.file}: ${dropped.join(', ')} ignored until you trust this folder`);
        }
        add(spec.layer, config, raw, spec.file, dropped);
      } else {
        add(spec.layer, raw, raw, spec.file);
      }
    }
    add('defaults', CONFIG_DEFAULTS, {});

    // Highest first: managed, flags, env, projectLocal, project, user, defaults.
    const order: ConfigLayerName[] = ['managed', 'flags', 'env', 'projectLocal', 'project', 'user', 'defaults'];
    this.#layers = order.flatMap((n) => {
      const l = byLayer.get(n);
      return l ? [l] : [];
    });
    this.#resolved = mergeLayers([...this.#layers].reverse().map((l) => l.config));
    this.#errors = errors;
    this.#warnings = warnings;
  }

  /** Re-read the files; publishes `config.changed` with the top-level keys that changed, and new errors. */
  reload(): string[] {
    const before = this.#resolved;
    const beforeErrors = new Set(this.#errors.map((e) => e.message));
    this.load();
    const keys = changedKeys(before, this.#resolved);
    const bus = this.#o.bus;
    if (bus) {
      for (const e of this.#errors) {
        if (!beforeErrors.has(e.message)) bus.emit('error', { code: e.code, message: e.message, hint: e.hint ?? '' });
      }
      if (keys.length > 0) bus.emit('config.changed', { keys });
    }
    return keys;
  }

  /** Hot reload: watch every config file until `signal` aborts. Returns a stop function. */
  watch(signal?: AbortSignal): () => void {
    return watchFiles(
      this.files().map((f) => f.file),
      () => {
        this.reload();
      },
      signal ? { signal } : {},
    );
  }
}
