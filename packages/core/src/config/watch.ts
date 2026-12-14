/**
 * Watching config files ([S05] §8 "Config hot reload"). Watches the folder of each file (a file that
 * does not exist yet can still appear) and calls `onChange` once per burst of events. Editors save
 * by rename or by several writes, so events are debounced.
 */
import { existsSync, type FSWatcher, watch } from 'node:fs';
import { basename, dirname } from 'node:path';

export interface WatchFilesOptions {
  /** Quiet period before `onChange` runs (ms). Default 75. */
  debounceMs?: number;
  signal?: AbortSignal;
}

/** Watch `files`; returns a function that stops watching. Folders that do not exist are skipped. */
export function watchFiles(files: readonly string[], onChange: () => void, opts: WatchFilesOptions = {}): () => void {
  const byDir = new Map<string, Set<string>>();
  for (const f of files) {
    const dir = dirname(f);
    if (!byDir.has(dir)) byDir.set(dir, new Set());
    byDir.get(dir)?.add(basename(f));
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const fire = (): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      onChange();
    }, opts.debounceMs ?? 75);
  };
  const watchers: FSWatcher[] = [];
  for (const [dir, names] of byDir) {
    if (!existsSync(dir)) continue;
    try {
      const w = watch(dir, { persistent: false }, (_event, name) => {
        // Some platforms omit the name; then any change in the folder counts.
        if (name === null || names.has(name.toString())) fire();
      });
      w.on('error', () => {}); // folder removed: stop hearing from it
      watchers.push(w);
    } catch {
      // Unwatchable folder (permissions, network drive): no hot reload for it.
    }
  }
  const stop = (): void => {
    if (timer) clearTimeout(timer);
    for (const w of watchers) w.close();
    watchers.length = 0;
  };
  opts.signal?.addEventListener('abort', stop, { once: true });
  return stop;
}
