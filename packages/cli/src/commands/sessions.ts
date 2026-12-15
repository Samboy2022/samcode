/**
 * `samcode sessions list|export|delete` and `samcode export <id>` ([S11] §5, [S13] §3–§4, Task 5.7).
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { exportSessionJson, exportSessionMarkdown, projectDataDir, SessionManager } from '@samcode-code/core';
import { type CliContext, loadCliCore } from '../core.js';
import { findProjectRoot } from '../session-core.js';
import { versionString } from '../version.js';

interface SessionsIO {
  out: (text: string) => void;
  err: (text: string) => void;
}

function openSessions(ctx: CliContext): SessionManager {
  const projectDir = findProjectRoot(ctx.cwd);
  const { paths } = loadCliCore({ ...ctx, cwd: projectDir });
  return new SessionManager({
    dir: join(projectDataDir(paths, projectDir), 'sessions'),
    cwd: projectDir,
    samcodeVersion: versionString(),
    onWarning: (m) => ctx.warn?.(`warning: ${m}\n`),
  });
}

export async function sessionsList(opts: { json?: boolean }, ctx: CliContext, io: SessionsIO): Promise<number> {
  const sessions = openSessions(ctx);
  try {
    const list = sessions.list();
    if (opts.json) {
      io.out(`${JSON.stringify(list, null, 2)}\n`);
      return 0;
    }
    if (list.length === 0) {
      io.out('No sessions in this project.\n');
      return 0;
    }
    for (const s of list) {
      const title = s.title || '(untitled)';
      const cost = `$${s.cost.costUsd.toFixed(4)}`;
      io.out(`${s.id}  ${s.updatedAt.slice(0, 16).replace('T', ' ')}  ${s.model}  ${cost}  ${title}\n`);
    }
    return 0;
  } finally {
    sessions.close();
  }
}

export async function sessionsExport(
  id: string,
  opts: { format?: 'md' | 'json'; out?: string },
  ctx: CliContext,
  io: SessionsIO,
): Promise<number> {
  const sessions = openSessions(ctx);
  try {
    const format = opts.format ?? 'md';
    const content =
      format === 'json'
        ? exportSessionJson(sessions.readRecords(id))
        : exportSessionMarkdown(sessions.load(id).detail());
    if (opts.out) {
      writeFileSync(opts.out, content, 'utf8');
      io.out(`Exported ${id} to ${opts.out}\n`);
    } else {
      io.out(content);
    }
    return 0;
  } finally {
    sessions.close();
  }
}

export async function sessionsDelete(id: string, ctx: CliContext, io: SessionsIO): Promise<number> {
  const sessions = openSessions(ctx);
  try {
    const deleted = sessions.delete(id);
    if (!deleted) {
      io.err(`No session ${id} found in this project.\n`);
      return 1;
    }
    io.out(`Deleted session ${id}\n`);
    return 0;
  } finally {
    sessions.close();
  }
}
