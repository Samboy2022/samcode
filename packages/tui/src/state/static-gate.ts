/**
 * Holds finished items back from `<Static>` until their code blocks are highlighted ([S04] S6.2).
 * `<Static>` writes an item once and never redraws it, and highlighting is async (shiki loads on
 * first use), so a reply with code waits in the live region, where it does redraw, until its
 * highlights are cached, or `timeoutMs` passes (then it is written in plain code colour).
 */
import { useEffect, useRef, useState } from 'react';
import { highlight, needsHighlight } from '../components/markdown/highlight.js';
import { codeBlocks } from '../components/markdown/Markdown.js';
import type { DoneItem } from './reducer.js';

export const HIGHLIGHT_WAIT_MS = 1500;

/** How many leading `done` items may go to `<Static>` now. */
export function useStaticGate(done: readonly DoneItem[], timeoutMs = HIGHLIGHT_WAIT_MS): number {
  const [, bump] = useState(0);
  const ready = useRef(new Set<string>());
  const waiting = useRef(new Map<string, Promise<unknown>>());
  let count = 0;
  let blocked: { id: string; blocks: { code: string; lang?: string }[] } | undefined;
  for (const item of done) {
    if (ready.current.has(item.id)) {
      count++;
      continue;
    }
    const blocks = item.kind === 'text' ? needsHighlight(codeBlocks(item.text)) : [];
    if (blocks.length === 0) {
      ready.current.add(item.id);
      count++;
      continue;
    }
    blocked = { id: item.id, blocks };
    break;
  }
  useEffect(() => {
    if (!blocked || waiting.current.has(blocked.id)) return;
    const { id } = blocked;
    const wait = Promise.race([
      Promise.all(blocked.blocks.map((b) => highlight(b.code, b.lang))),
      new Promise((r) => setTimeout(r, timeoutMs)),
    ]).then(() => {
      ready.current.add(id);
      bump((n) => n + 1);
    });
    waiting.current.set(id, wait);
  });
  return count;
}
