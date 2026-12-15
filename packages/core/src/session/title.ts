/**
 * Automatic session title generation ([S13] §2, [S04] S9.1):
 * After the first assistant reply, uses `smallModel` (fallback `session.model`) to generate
 * a ≤ 6-word title from the first user message. On failure, falls back to the first 50 chars.
 */

import type { LanguageModel } from 'ai';
import type { ModelRef } from '../api/types.js';
import { recordSideUsage } from '../cost/side-usage.js';
import type { CostTracker } from '../cost/tracker.js';
import type { Session } from './session.js';

export const MAX_TITLE_WORDS = 6;
export const FALLBACK_TITLE_CHARS = 50;

/** Fallback title: first 50 characters of the first user text (single line). */
export function fallbackTitle(userText: string): string {
  const clean = userText.replace(/\s+/g, ' ').trim();
  if (!clean) return 'Untitled session';
  return clean.length <= FALLBACK_TITLE_CHARS ? clean : `${clean.slice(0, FALLBACK_TITLE_CHARS).trimEnd()}…`;
}

/** Normalise a model-generated title to ≤ 6 words, stripping quotes and trailing punctuation. */
export function normalizeTitle(raw: string): string {
  const singleLine = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find(Boolean);
  if (!singleLine) return '';
  const unquoted = singleLine.replace(/^["'`#*\-\s]+|["'`.\s]+$/g, '').trim();
  const words = unquoted.split(/\s+/).filter(Boolean).slice(0, MAX_TITLE_WORDS);
  return words.join(' ');
}

export interface GenerateTitleOptions {
  session: Session;
  models: { getModel(ref: ModelRef): Promise<LanguageModel> };
  smallModel?: ModelRef;
  /** Records the title call's usage like a step's ([S09] §8). */
  cost?: CostTracker;
  signal?: AbortSignal;
}

/** Generate and persist a title for `session` if it doesn't already have one. */
export async function generateSessionTitle(options: GenerateTitleOptions): Promise<string> {
  const { session } = options;
  if (session.title) return session.title;
  const firstUser = session.messages.find((m) => m.role === 'user');
  const userText = (firstUser?.parts ?? [])
    .filter((p): p is { type: 'text'; text: string } => p.type === 'text' && !p.mention)
    .map((p) => p.text)
    .join(' ')
    .trim();
  if (!userText) return '';

  const fallback = fallbackTitle(userText);
  let title = fallback;
  try {
    const ref = options.smallModel ?? session.model;
    const model = await options.models.getModel(ref);
    const { streamText } = await import('ai');
    const res = streamText({
      model,
      prompt: `Generate a concise title of at most 6 words summarising this coding request. Output ONLY the title, no quotes or punctuation.\n\nRequest: ${userText.slice(0, 500)}`,
      ...(options.signal ? { abortSignal: options.signal } : {}),
      maxRetries: 0,
      onError: () => undefined,
    });
    const generated = normalizeTitle(await res.text);
    await recordSideUsage({
      session,
      model: ref,
      usage: res.totalUsage,
      ...(options.cost ? { cost: options.cost } : {}),
      kind: 'title',
    });
    if (generated) title = generated;
  } catch {
    // Fallback to first 50 chars ([S13] §2)
  }
  session.setMeta({ title });
  session.sync();
  return title;
}
