/**
 * Host services for the TUI input box ([S04] S6.4): input history in `<state>/input-history.jsonl`,
 * project files for `@` (.gitignore and `ignore` config respected), `!` shell runs (hard-deny list
 * applies) and image files for attachments.
 */
import { appendFile, mkdir, readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, extname, isAbsolute, join, resolve } from 'node:path';
import { DEFAULT_IGNORE, runUserShell, type SamCodeConfig, walk } from '@samcode-code/core';
import type { InputServices } from '@samcode-code/tui';

export const MAX_FILES = 20_000;
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const HISTORY_KEEP = 500;

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};

export function createInputServices(o: {
  projectDir: string;
  stateDir: string;
  configDir: string;
  config: SamCodeConfig;
}): InputServices {
  const historyFile = join(o.stateDir, 'input-history.jsonl');
  let files: Promise<string[]> | undefined;
  return {
    history: {
      async load() {
        try {
          const lines = (await readFile(historyFile, 'utf8')).split('\n').filter(Boolean);
          return lines.slice(-HISTORY_KEEP).flatMap((l) => {
            try {
              const v = JSON.parse(l) as { text?: unknown };
              return typeof v.text === 'string' ? [v.text] : [];
            } catch {
              return [];
            }
          });
        } catch {
          return [];
        }
      },
      async append(text) {
        await mkdir(dirname(historyFile), { recursive: true });
        await appendFile(historyFile, `${JSON.stringify({ text, at: new Date().toISOString() })}\n`, 'utf8');
      },
    },
    listFiles(signal) {
      files ??= (async () => {
        const out: string[] = [];
        const ignore = [...DEFAULT_IGNORE, ...(o.config.ignore ?? [])];
        for await (const e of walk(o.projectDir, { ignore, limit: MAX_FILES, ...(signal ? { signal } : {}) })) {
          if (!e.dir) out.push(e.path);
        }
        return out;
      })();
      return files;
    },
    runShell: (command, signal) =>
      runUserShell(command, {
        cwd: o.projectDir,
        signal,
        configDir: o.configDir,
        ...(o.config.shell ? { shell: o.config.shell } : {}),
      }),
    async readImage(path) {
      const mime = MIME[extname(path).toLowerCase()];
      if (!mime) return undefined;
      const expanded = path.startsWith('~') ? join(homedir(), path.slice(1)) : path;
      const abs = isAbsolute(expanded) ? expanded : resolve(o.projectDir, expanded);
      try {
        const s = await stat(abs);
        if (!s.isFile() || s.size > MAX_IMAGE_BYTES) return undefined;
        return { data: (await readFile(abs)).toString('base64'), mime };
      } catch {
        return undefined;
      }
    },
  };
}
