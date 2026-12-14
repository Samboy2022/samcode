/**
 * Background commands ([S08] §2.2): one store per session, output kept in a 1 MB ring buffer, every
 * process killed when the session closes or SamCode exits.
 */
import type { ChildProcess } from 'node:child_process';
import type { Session } from '../../session/session.js';
import { killTree, killTreeNow, stripAnsi } from './process.js';

export const RING_BYTES = 1024 * 1024;

export interface BackgroundJob {
  id: string;
  command: string;
  child: ChildProcess;
  /** Characters ever written (the ring holds the last RING_BYTES of them). */
  written: number;
  ring: string;
  /** Position up to which `bash_output` has returned output. */
  readTo: number;
  exitCode: number | null;
  exited: boolean;
}

const live = new Set<ChildProcess>();
let exitHookInstalled = false;

function trackForExit(child: ChildProcess): void {
  live.add(child);
  child.once('exit', () => live.delete(child));
  if (!exitHookInstalled) {
    exitHookInstalled = true;
    process.once('exit', () => {
      for (const c of live) killTreeNow(c);
    });
  }
}

export class BackgroundJobs {
  readonly #jobs = new Map<string, BackgroundJob>();
  #next = 1;

  add(command: string, child: ChildProcess): BackgroundJob {
    const job: BackgroundJob = {
      id: `bash_${this.#next++}`,
      command,
      child,
      written: 0,
      ring: '',
      readTo: 0,
      exitCode: null,
      exited: false,
    };
    const onData = (b: Buffer) => {
      const text = b.toString('utf8');
      job.written += text.length;
      job.ring = (job.ring + text).slice(-RING_BYTES);
    };
    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    child.once('exit', (code, signal) => {
      job.exited = true;
      job.exitCode = code ?? (signal ? 128 : null);
    });
    trackForExit(child);
    this.#jobs.set(job.id, job);
    return job;
  }

  get(id: string): BackgroundJob | undefined {
    return this.#jobs.get(id);
  }

  ids(): string[] {
    return [...this.#jobs.keys()];
  }

  /** Output since the last call (ANSI stripped) and whether some of it was dropped from the ring. */
  readNew(job: BackgroundJob): { text: string; dropped: number } {
    const start = job.written - job.ring.length;
    const from = Math.max(job.readTo, start);
    const dropped = from - job.readTo;
    const text = stripAnsi(job.ring.slice(from - start));
    job.readTo = job.written;
    return { text, dropped };
  }

  kill(job: BackgroundJob): void {
    killTree(job.child);
  }

  killAll(): void {
    for (const job of this.#jobs.values()) if (!job.exited) killTree(job.child, 0);
  }
}

const stores = new WeakMap<Session, BackgroundJobs>();

export function backgroundJobs(session: Session): BackgroundJobs {
  let jobs = stores.get(session);
  if (jobs === undefined) {
    const created = new BackgroundJobs();
    session.onClose(() => created.killAll());
    stores.set(session, created);
    jobs = created;
  }
  return jobs;
}

const cwds = new WeakMap<Session, string>();

/** The folder the session's shell is in (persistent `cd`, [S08] §2.2). */
export const shellCwd = (session: Session, fallback: string) => cwds.get(session) ?? fallback;
export const setShellCwd = (session: Session, dir: string) => void cwds.set(session, dir);
