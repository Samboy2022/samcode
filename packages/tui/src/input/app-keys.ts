/** App-level shortcuts on an empty input box ([S03] §7, [S11] §3–§4). */
import type { Key } from 'ink';

export function appKeys(o: {
  exit: () => void;
  help: () => void;
  rewind: () => void;
  canRewind: () => boolean;
  /** When Esc was last pressed on an empty input (Esc Esc opens Rewind). */
  escAt: { current: number };
}): (input: string, key: Key, empty: boolean) => true | undefined {
  return (input, key, empty) => {
    // Ctrl+D on an empty input quits.
    if (key.ctrl && input === 'd' && empty) {
      o.exit();
      return true;
    }
    // `?` on an empty input opens help.
    if (input === '?' && empty && !key.ctrl && !key.meta) {
      o.help();
      return true;
    }
    // Esc Esc on an empty input opens the Rewind dialog (Task 5.8).
    if (key.escape && empty && o.canRewind()) {
      const now = Date.now();
      if (now - o.escAt.current < 600) {
        o.escAt.current = 0;
        o.rewind();
        return true;
      }
      o.escAt.current = now;
    }
    return undefined;
  };
}
