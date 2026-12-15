/**
 * `SessionManager` ([S05] §4, [S13] §1): creates, loads and lists the sessions of one project.
 * Files live in `<data>/projects/<project-hash>/sessions/<ses_id>.jsonl`; `index.json` caches each
 * session's `SessionInfo` for fast pickers and is rebuilt by replaying the files when missing or bad.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { SessionInfoSchema } from '../api/schemas.js';
import type { ModelRef, SessionInfo } from '../api/types.js';
import type { EventBus } from '../bus/bus.js';
import { JsonlWriter, readJsonl } from '../storage/jsonl.js';
import { SamCodeError } from '../util/errors.js';
import { newId } from '../util/id.js';
import { type SessionRecord, SessionRecordSchema } from './records.js';
import { Session } from './session.js';

export interface SessionManagerOptions {
  /** The project's `sessions` folder. */
  dir: string;
  cwd: string;
  samcodeVersion: string;
  bus?: EventBus;
  now?: () => Date;
  onWarning?: (message: string) => void;
}

const IndexSchema = z.object({ v: z.literal(1), sessions: z.record(z.string(), SessionInfoSchema) });
const SESSION_FILE = /^ses_[0-9A-Z]{26}\.jsonl$/;

export class SessionManager {
  readonly #o: SessionManagerOptions;
  readonly #open = new Map<string, Session>();
  #index: Record<string, SessionInfo> | undefined;

  constructor(options: SessionManagerOptions) {
    this.#o = options;
  }

  get indexFile(): string {
    return join(this.#o.dir, 'index.json');
  }

  create(meta: { agent: string; model: ModelRef; title?: string; parentId?: string }): Session {
    const now = this.#o.now?.() ?? new Date();
    const id = newId('ses', now.getTime());
    const header = {
      id,
      cwd: this.#o.cwd,
      createdAt: now.toISOString(),
      samcodeVersion: this.#o.samcodeVersion,
      ...(meta.parentId !== undefined ? { parentId: meta.parentId } : {}),
    };
    const { parentId: _p, ...rest } = meta;
    const session = Session.create(header, rest, this.#deps(id));
    this.#open.set(id, session);
    return session;
  }

  /** Load a session by replaying its file; an already-open session is returned as-is. */
  load(id: string): Session {
    const open = this.#open.get(id);
    if (open) return open;
    const session = Session.replay(this.#readRecords(id), this.#deps(id));
    this.#open.set(id, session);
    return session;
  }

  /** All sessions of this project, newest first (from `index.json`; rebuilt when missing). Child sessions hidden by default ([S13] §3). */
  list(opts: { includeChildren?: boolean } = {}): SessionInfo[] {
    return Object.values(this.#loadIndex())
      .filter((s) => opts.includeChildren || s.parentId === undefined)
      .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  }

  /** Most recent top-level session for this project (`samcode -c`, [S13] §3). */
  latest(): SessionInfo | undefined {
    return this.list()[0];
  }

  /** Rename a session and update the index. */
  rename(id: string, title: string): SessionInfo {
    const s = this.load(id);
    s.setMeta({ title });
    s.sync();
    return s.info();
  }

  /** Delete a session file and remove it from `index.json`. */
  delete(id: string): boolean {
    const open = this.#open.get(id);
    if (open) {
      open.close();
      this.#open.delete(id);
    }
    const file = this.#file(id);
    const existed = existsSync(file);
    if (existed) rmSync(file, { force: true });
    const index = this.#loadIndex();
    if (id in index) {
      delete index[id];
      this.#writeIndex();
    }
    return existed;
  }

  /** Read the raw JSONL records for a session (used by JSON export, [S13] §4). */
  readRecords(id: string): SessionRecord[] {
    return this.#readRecords(id);
  }

  close(): void {
    for (const s of this.#open.values()) s.close();
    this.#open.clear();
  }

  #file(id: string): string {
    // Ids come from the command line (`sessions delete <id>`): no path separators or `..`, so a path
    // never leaves the sessions folder.
    if (!/^[A-Za-z0-9_-]+$/.test(id)) {
      throw new SamCodeError('SESSION_NOT_FOUND', `"${id}" is not a session id.`, {
        hint: 'Run `samcode sessions list` to see session ids.',
      });
    }
    return join(this.#o.dir, `${id}.jsonl`);
  }

  #deps(id: string) {
    return {
      writer: new JsonlWriter(this.#file(id)),
      ...(this.#o.bus ? { bus: this.#o.bus } : {}),
      ...(this.#o.now ? { now: this.#o.now } : {}),
      onSync: (s: Session) => this.#updateIndex(s.info()),
    };
  }

  #readRecords(id: string): SessionRecord[] {
    const file = this.#file(id);
    if (!existsSync(file)) {
      throw new SamCodeError('SESSION_NOT_FOUND', `No session ${id} in this project.`, {
        hint: 'Run `samcode sessions` to list sessions.',
      });
    }
    const { records, warnings } = readJsonl(file);
    const out: SessionRecord[] = [];
    records.forEach((r, i) => {
      const parsed = SessionRecordSchema.safeParse(r);
      if (parsed.success) out.push(parsed.data);
      else warnings.push(`${file}: record ${i + 1} is not a valid v1 record; skipped.`);
    });
    for (const w of warnings) this.#o.onWarning?.(w);
    return out;
  }

  #loadIndex(): Record<string, SessionInfo> {
    if (this.#index) return this.#index;
    try {
      const parsed = IndexSchema.safeParse(JSON.parse(readFileSync(this.indexFile, 'utf8')));
      if (parsed.success) {
        this.#index = parsed.data.sessions as Record<string, SessionInfo>;
        return this.#index;
      }
    } catch {
      // missing or unreadable: rebuild below
    }
    return this.rebuildIndex();
  }

  /** Replay every session file into a fresh `index.json`. */
  rebuildIndex(): Record<string, SessionInfo> {
    const index: Record<string, SessionInfo> = {};
    const files = existsSync(this.#o.dir) ? readdirSync(this.#o.dir).filter((f) => SESSION_FILE.test(f)) : [];
    for (const f of files) {
      const id = f.slice(0, -'.jsonl'.length);
      try {
        index[id] = (this.#open.get(id) ?? Session.replay(this.#readRecords(id))).info();
      } catch (err) {
        this.#o.onWarning?.(`${this.#file(id)}: unreadable session skipped (${(err as Error).message}).`);
      }
    }
    this.#index = index;
    this.#writeIndex();
    return index;
  }

  #updateIndex(info: SessionInfo): void {
    const index = this.#loadIndex();
    index[info.id] = info;
    this.#writeIndex();
  }

  #writeIndex(): void {
    mkdirSync(this.#o.dir, { recursive: true });
    const tmp = `${this.indexFile}.${process.pid}.tmp`;
    writeFileSync(tmp, `${JSON.stringify({ v: 1, sessions: this.#index ?? {} }, null, 1)}\n`, { mode: 0o600 });
    renameSync(tmp, this.indexFile);
  }
}
