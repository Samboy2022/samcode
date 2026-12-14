/**
 * Merging config layers ([S10] §1): objects merge deeply, arrays replace, except `instructions` and
 * `plugins` (concatenated without duplicates) and `mcp` (merged by server name, each entry replaced
 * whole). Untrusted folders: the project layers keep only keys that cannot run code, send data or
 * loosen safety ([S16] §3).
 */
import type { SamCodeConfig } from './schema.js';

type Obj = Record<string, unknown>;

/** Arrays merged across layers instead of replaced. */
const CONCAT_KEYS = new Set(['instructions', 'plugins']);
/** Objects whose entries replace whole (no deep merge inside one entry). */
const BY_KEY = new Set(['mcp']);

/**
 * Keys an untrusted project may set. An allow-list, so a key added later is kept out until someone
 * decides it is safe. Left out on purpose: `provider` (baseURL/headers could receive your key),
 * `permission` + `protectedBranches` (the engine applies them as stricter-only layers), `hooks`,
 * `plugins`, `mcp`, `lsp`, `shell`, `tools`, `skills`, `agents` (run code or change permissions),
 * `sandbox`, `sessions`, `budget` (safety limits), `telemetry`, `autoupdate`, `channel`, `cloud`.
 */
export const UNTRUSTED_PROJECT_KEYS: ReadonlySet<string> = new Set([
  '$schema',
  'model',
  'smallModel',
  'fallbackModels',
  'reasoning',
  'disabledProviders',
  'agent',
  'maxSteps',
  'instructions',
  'compaction',
  'edit',
  'ignore',
  'theme',
  'ui',
  'keybinds',
  'language',
  'currency',
]);

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function deepMerge(base: Obj, over: Obj, top: boolean): Obj {
  const out: Obj = { ...base };
  for (const [key, value] of Object.entries(over)) {
    if (value === undefined) continue;
    const prev = out[key];
    if (top && CONCAT_KEYS.has(key) && Array.isArray(prev) && Array.isArray(value)) {
      out[key] = [...new Set([...prev, ...value])];
    } else if (top && BY_KEY.has(key) && isObj(prev) && isObj(value)) {
      out[key] = { ...prev, ...value };
    } else if (isObj(prev) && isObj(value)) {
      out[key] = deepMerge(prev, value, false);
    } else {
      out[key] = value;
    }
  }
  return out;
}

/** Merge `over` on top of `base` (over wins). */
export function mergeConfig(base: SamCodeConfig, over: SamCodeConfig): SamCodeConfig {
  return deepMerge(base as Obj, over as Obj, true) as SamCodeConfig;
}

/** Merge layers given lowest precedence first. */
export function mergeLayers(layers: readonly SamCodeConfig[]): SamCodeConfig {
  return layers.reduce<SamCodeConfig>((acc, l) => mergeConfig(acc, l), {});
}

/** The part of a project config an untrusted folder may apply, plus the keys that were dropped. */
export function restrictProjectConfig(config: SamCodeConfig): { config: SamCodeConfig; dropped: string[] } {
  const kept: Obj = {};
  const dropped: string[] = [];
  for (const [key, value] of Object.entries(config)) {
    if (UNTRUSTED_PROJECT_KEYS.has(key)) kept[key] = value;
    else dropped.push(key);
  }
  return { config: kept as SamCodeConfig, dropped };
}

/** Dotted paths of every leaf (non-object value) in a config: what a managed layer locks. */
export function leafPaths(value: unknown, prefix = ''): string[] {
  if (!isObj(value)) return prefix ? [prefix] : [];
  const out: string[] = [];
  for (const [k, v] of Object.entries(value)) out.push(...leafPaths(v, prefix ? `${prefix}.${k}` : k));
  return out;
}

/** Value at a dotted path, or undefined. */
export function getPath(value: unknown, path: string): unknown {
  if (path === '') return value;
  let cur: unknown = value;
  for (const seg of path.split('.')) {
    if (!isObj(cur)) return undefined;
    cur = cur[seg];
  }
  return cur;
}

/** Top-level keys whose values differ between two configs. */
export function changedKeys(a: SamCodeConfig, b: SamCodeConfig): string[] {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].filter((k) => JSON.stringify((a as Obj)[k]) !== JSON.stringify((b as Obj)[k])).sort();
}
