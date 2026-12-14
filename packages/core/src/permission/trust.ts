/**
 * Folder trust ([S08] §3.5, [S16] §3 / T3): one `trust.json` per decided folder in
 * `<data>/projects/<hash>/`. A decision covers the folder and its subfolders; the nearest decided
 * folder (walking up from the working folder) wins, so an "untrusted" subfolder beats a trusted parent.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { z } from 'zod';
import { projectDataDir, type SamCodePaths } from '../util/paths.js';

const TrustFileSchema = z.object({
  version: z.literal(1),
  path: z.string(),
  trusted: z.boolean(),
  decidedAt: z.string(),
});
export type TrustFile = z.infer<typeof TrustFileSchema>;

export type TrustState =
  | { state: 'trusted' | 'untrusted'; folder: string; decidedAt: string }
  /** Never decided: ask (TUI); headless runs treat it as untrusted. */
  | { state: 'unknown' };

/** What restricted mode turns off ([S16] §3). Later tasks (hooks, plugins, MCP, commands) consult it. */
export interface TrustPolicy {
  trusted: boolean;
  hooks: boolean;
  plugins: boolean;
  projectMcp: boolean;
  /** Project `permission` rules may only make decisions stricter. */
  projectRulesRestricted: boolean;
  autoMode: boolean;
  /** Custom commands with !`cmd` expansion ask first. */
  confirmCommandExpansion: boolean;
}

export function trustPolicy(trusted: boolean, opts: { sandbox?: boolean } = {}): TrustPolicy {
  return {
    trusted,
    hooks: trusted,
    plugins: trusted,
    projectMcp: trusted,
    projectRulesRestricted: !trusted,
    autoMode: trusted || (opts.sandbox ?? false),
    confirmCommandExpansion: !trusted,
  };
}

export class TrustStore {
  readonly #paths: SamCodePaths;
  readonly #now: () => Date;

  constructor(paths: SamCodePaths, opts: { now?: () => Date } = {}) {
    this.#paths = paths;
    this.#now = opts.now ?? (() => new Date());
  }

  #file(folder: string): string {
    return join(projectDataDir(this.#paths, folder), 'trust.json');
  }

  #read(folder: string): TrustFile | undefined {
    const file = this.#file(folder);
    if (!existsSync(file)) return undefined;
    try {
      const parsed = TrustFileSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
      // A file that is damaged, or belongs to another path with the same hash, counts as no decision.
      return parsed.success && parsed.data.path === folder ? parsed.data : undefined;
    } catch {
      return undefined;
    }
  }

  /** Every decided folder, trusted ones first (`/settings → Permissions`, [S16] §3). */
  list(): TrustFile[] {
    const root = dirname(projectDataDir(this.#paths, '/'));
    if (!existsSync(root)) return [];
    const out: TrustFile[] = [];
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      try {
        const parsed = TrustFileSchema.safeParse(
          JSON.parse(readFileSync(join(root, entry.name, 'trust.json'), 'utf8')),
        );
        if (parsed.success) out.push(parsed.data);
      } catch {
        // no decision in this project folder
      }
    }
    return out.sort((a, b) => Number(b.trusted) - Number(a.trusted) || a.path.localeCompare(b.path));
  }

  /** The decision that applies to `cwd`: its own, or the nearest parent folder's. */
  status(cwd: string): TrustState {
    let folder = resolve(cwd);
    for (;;) {
      const t = this.#read(folder);
      if (t !== undefined) return { state: t.trusted ? 'trusted' : 'untrusted', folder, decidedAt: t.decidedAt };
      const parent = dirname(folder);
      if (parent === folder) return { state: 'unknown' };
      folder = parent;
    }
  }

  isTrusted(cwd: string): boolean {
    return this.status(cwd).state === 'trusted';
  }

  /** Record the answer to "Do you trust the files in this folder?" for `folder` (and its subfolders). */
  decide(folder: string, trusted: boolean): TrustFile {
    const path = resolve(folder);
    const record: TrustFile = { version: 1, path, trusted, decidedAt: this.#now().toISOString() };
    const file = this.#file(path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
    return record;
  }

  /**
   * Revoke the decision that applies to `cwd` (its own or the parent's that covers it), so the folder
   * is untrusted and asked about again. Returns the folder whose decision was removed.
   */
  revoke(cwd: string): string | undefined {
    const s = this.status(cwd);
    if (s.state === 'unknown') return undefined;
    rmSync(this.#file(s.folder), { force: true });
    return s.folder;
  }
}
