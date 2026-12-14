/**
 * Ctrl+G ([S03] §7): edit the prompt in `$VISUAL` / `$EDITOR` (Notepad on Windows, `vi`
 * elsewhere). The TUI leaves raw mode while the editor owns the terminal and redraws afterwards.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function editorCommand(
  env: Readonly<Record<string, string | undefined>> = process.env,
  platform: NodeJS.Platform = process.platform,
): string {
  return env.VISUAL || env.EDITOR || (platform === 'win32' ? 'notepad' : 'vi');
}

/**
 * Open `text` in the editor and return what was saved, or undefined if the editor failed. The
 * editor command may carry arguments (`code --wait`), so it runs through the shell.
 */
export function editInEditor(
  text: string,
  o: { env?: Readonly<Record<string, string | undefined>>; run?: typeof spawnSync } = {},
): string | undefined {
  const dir = mkdtempSync(join(tmpdir(), 'samcode-prompt-'));
  const file = join(dir, 'PROMPT.md');
  try {
    writeFileSync(file, text, 'utf8');
    const cmd = editorCommand(o.env);
    const r = (o.run ?? spawnSync)(`${cmd} "${file}"`, { stdio: 'inherit', shell: true });
    if (r.error || r.status !== 0) return undefined;
    return readFileSync(file, 'utf8').replace(/\n$/, '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
