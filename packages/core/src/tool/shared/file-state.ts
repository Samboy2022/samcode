/**
 * Stale-read protection and atomic writes for `edit`, `multi_edit` and `write` ([S08] §2.1 steps 2, 4, 5).
 * A file counts as unchanged when its content hash equals the snapshot `read` recorded (D24).
 */
import { createHash, randomBytes } from 'node:crypto';
import { chmod, mkdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type { ToolContext } from '../types.js';

export const STALE_READ_ERROR = 'File changed since last read (or never read). Read it again before editing.';

export const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

export type Loaded = { ok: true; bytes: Buffer; mode: number } | { ok: false; error: string; missing?: boolean };

/** Read an existing file for editing; fails if it is missing, a folder, or not read at this version. */
export async function loadForEdit(
  ctx: Pick<ToolContext, 'session'> & { signal?: AbortSignal },
  abs: string,
  shown: string,
): Promise<Loaded> {
  let info: Awaited<ReturnType<typeof stat>>;
  try {
    info = await stat(abs);
  } catch {
    return { ok: false, missing: true, error: `File not found: ${shown}. Use the write tool to create a new file.` };
  }
  if (info.isDirectory()) return { ok: false, error: `${shown} is a folder, not a file.` };
  const bytes = await readFile(abs, ctx.signal ? { signal: ctx.signal } : {});
  const snap = ctx.session.readSnapshot(abs);
  if (snap === undefined || snap.hash !== sha256(bytes)) return { ok: false, error: STALE_READ_ERROR };
  return { ok: true, bytes, mode: Number(info.mode) & 0o7777 };
}

/** Write via a temp file in the same folder + rename. Follows a symlink to its target. */
export async function atomicWrite(abs: string, bytes: Uint8Array, mode?: number): Promise<void> {
  const target = await realpath(abs).catch(() => abs);
  const dir = dirname(target);
  await mkdir(dir, { recursive: true });
  const tmp = join(dir, `.${basename(target)}.${randomBytes(4).toString('hex')}.samcode.tmp`);
  try {
    await writeFile(tmp, bytes, mode === undefined ? {} : { mode });
    if (mode !== undefined) await chmod(tmp, mode);
    await rename(tmp, target);
  } catch (err) {
    await rm(tmp, { force: true });
    throw err;
  }
}

/** After a write: the new version counts as read, so the next edit needs no re-read. */
export async function recordWritten(ctx: ToolContext, abs: string, bytes: Uint8Array): Promise<void> {
  const info = await stat(abs);
  ctx.session.recordRead(abs, { mtimeMs: info.mtimeMs, hash: sha256(bytes) });
}
