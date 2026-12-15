/**
 * What a submitted line becomes ([S11] §2 prefixes, [S04] S6.4): `/command`, `!shell`, `#memory`
 * or a prompt. A prompt's `@image.png` mentions become image parts when the model can see images
 * (otherwise a warning, [S07] §6).
 */
import type { ImagePart, TextPart } from '@samcode-code/core';
import { t } from '../i18n/en.js';
import type { NoteTone } from '../state/reducer.js';
import { imageMentions } from './mentions.js';
import type { InputServices } from './services.js';

export type SubmitKind = 'command' | 'shell' | 'memory' | 'prompt';

export function submitKind(text: string): SubmitKind {
  const s = text.trimStart();
  if (s.startsWith('/')) return 'command';
  if (s.startsWith('!')) return 'shell';
  if (s.startsWith('#')) return 'memory';
  return 'prompt';
}

export interface BuiltPrompt {
  parts: (TextPart | ImagePart)[];
  notes: { text: string; tone: 'warning' | 'error' }[];
}

export async function buildPrompt(
  text: string,
  o: { services?: InputServices; vision?: boolean; model?: string },
): Promise<BuiltPrompt> {
  const parts: (TextPart | ImagePart)[] = [{ type: 'text', text }];
  const notes: BuiltPrompt['notes'] = [];
  const paths = imageMentions(text);
  if (paths.length === 0 || !o.services?.readImage) return { parts, notes };
  if (o.vision === false) {
    notes.push({ text: t('image.noVision', { model: o.model ?? '', count: paths.length }), tone: 'warning' });
    return { parts, notes };
  }
  for (const path of paths) {
    const img = await o.services.readImage(path).catch(() => undefined);
    if (img) parts.push({ type: 'image', data: img.data, mime: img.mime });
    else notes.push({ text: t('image.unreadable', { path }), tone: 'warning' });
  }
  return { parts, notes };
}

/** The note for a finished `!command`. */
export function shellNote(
  command: string,
  r: { output: string; exitCode: number; refused?: string; timedOut?: boolean },
): { text: string; tone: 'info' | 'warning' | 'error' } {
  if (r.refused) return { text: t('shell.refused', { reason: r.refused }), tone: 'error' };
  const head = r.timedOut ? t('shell.timeout', { command }) : t('shell.exit', { command, code: r.exitCode });
  return { text: r.output ? `${head}\n${r.output}` : head, tone: r.exitCode === 0 ? 'info' : 'warning' };
}

/** `!command`: runs it in the user's shell (Esc stops it via `abort`) and notes the result. */
export async function runUserShell(
  command: string,
  run: InputServices['runShell'] | undefined,
  abort: { current: AbortController | undefined },
  note: (text: string, tone?: NoteTone) => void,
): Promise<void> {
  if (!run || !command) return note(t('shell.unavailable'), 'warning');
  const ac = new AbortController();
  abort.current = ac;
  try {
    const r = shellNote(command, await run(command, ac.signal));
    note(r.text, r.tone);
  } finally {
    abort.current = undefined;
  }
}
