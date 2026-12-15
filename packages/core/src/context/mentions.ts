/**
 * `MentionResolver` ([S07] §6, [S04] S8.3, [S16] T5):
 * Resolves `@file`, `@file#L10-40`, `@dir/`, `@https://…` mentions and `file`/`image` attachments.
 * - Files > 2,000 lines are truncated to the first 2,000 lines with a note.
 * - Protected files (`.env*`, `*.pem`, `id_*`, outside project) go through `PermissionEngine.check()`.
 * - `@https://…` goes through `web_fetch` permission check before fetching.
 * - Images are sent only to vision-capable models; otherwise a warning note is returned.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, isAbsolute, resolve } from 'node:path';
import { escapeDelimiter } from '../agent/history.js';
import type { Part, PermissionAnswer } from '../api/types.js';
import type { EventBus } from '../bus/bus.js';
import type { PermissionEngine } from '../permission/engine.js';
import type { SessionPermissionMode } from '../session/session.js';
import { newId } from '../util/id.js';

export const MAX_MENTION_LINES = 2_000;
export const MAX_MENTION_URL_BYTES = 100 * 1024;
export const MAX_MENTION_DIR_ENTRIES = 200;

const IMAGE_MIMES: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};

export interface ParsedMention {
  raw: string;
  kind: 'url' | 'path';
  target: string;
  range?: [number, number];
}

export interface MentionResolverOptions {
  cwd: string;
  permissions: PermissionEngine;
  askPermission?: (req: {
    requestId: string;
    callId: string;
    tool: string;
    input: unknown;
    suggestedPattern?: string;
  }) => Promise<PermissionAnswer>;
  /** Drops a pending ask when the turn is interrupted. */
  cancelAsk?: (requestId: string) => void;
  /** `permission.asked` / `permission.answered` go here, so the TUI shows the prompt. */
  bus?: EventBus;
  fetch?: typeof globalThis.fetch;
}

export interface ResolveMentionsContext {
  sessionId: string;
  mode: SessionPermissionMode;
  vision: boolean;
  signal?: AbortSignal;
}

export interface ResolvedMentions {
  parts: Part[];
  warnings: string[];
}

/** Extract `@file`, `@file#L10-40`, `@dir/`, and `@https://…` tokens from prompt text. */
export function parseMentions(text: string): ParsedMention[] {
  const out: ParsedMention[] = [];
  const seen = new Set<string>();
  // Require start of string or whitespace before `@` so email addresses (`a@b.com`) are ignored.
  const re = /(?:^|\s)@([^\s,;()[\]{}'"]+)/g;
  for (let m = re.exec(text); m !== null; m = re.exec(text)) {
    const token = (m[1] ?? '').replace(/[.:]+$/, '');
    if (!token || seen.has(token)) continue;
    seen.add(token);

    if (/^https?:\/\//i.test(token)) {
      out.push({ raw: `@${token}`, kind: 'url', target: token });
      continue;
    }

    const rangeMatch = /^(.+?)#L(\d+)(?:-L?(\d+))?$/i.exec(token);
    if (rangeMatch) {
      const target = rangeMatch[1] ?? '';
      const start = Math.max(1, Number(rangeMatch[2]));
      const end = rangeMatch[3] ? Math.max(start, Number(rangeMatch[3])) : start;
      out.push({ raw: `@${token}`, kind: 'path', target, range: [start, end] });
    } else {
      out.push({ raw: `@${token}`, kind: 'path', target: token });
    }
  }
  return out;
}

async function authorize(
  o: MentionResolverOptions,
  ctx: ResolveMentionsContext,
  tool: 'read' | 'web_fetch',
  value: string,
  input: unknown,
): Promise<{ allowed: boolean; reason?: string }> {
  const result = await o.permissions.check({
    sessionId: ctx.sessionId,
    tool,
    subject: { tool, value },
    input,
    mode: ctx.mode,
    cwd: o.cwd,
  });
  if (result.decision === 'allow') return { allowed: true };
  if (result.decision === 'deny') {
    return { allowed: false, reason: result.reason ?? `Permission denied for ${tool}(${value}).` };
  }
  // decision === 'ask': same flow as a tool call (dispatch.ts): event for the UI, Esc cancels.
  if (!o.askPermission) {
    return { allowed: false, reason: `Permission required for ${tool}(${value}) (denied in non-interactive mode).` };
  }
  const requestId = newId('req');
  const callId = newId('call');
  const sid = { sessionId: ctx.sessionId };
  const asked = {
    requestId,
    callId,
    tool,
    input,
    subject: { tool, value },
    ...(result.ruleKey ? { ruleKey: result.ruleKey } : {}),
    ...(result.suggestedPattern ? { suggestedPattern: result.suggestedPattern } : {}),
    ...(result.risk ? { risk: result.risk } : {}),
    ...(result.reason ? { reason: result.reason } : {}),
    preview: value,
  };
  o.bus?.emit('permission.asked', asked, sid);
  const signal = ctx.signal;
  const aborted = new Promise<undefined>((done) => {
    if (signal?.aborted) done(undefined);
    signal?.addEventListener('abort', () => done(undefined), { once: true });
  });
  const answer = await Promise.race([o.askPermission(asked), aborted]);
  if (answer === undefined) {
    o.cancelAsk?.(requestId);
    return { allowed: false, reason: 'Cancelled by the user.' };
  }
  o.bus?.emit('permission.answered', { requestId, callId, answer }, sid);
  if (answer.answer === 'deny') {
    return { allowed: false, reason: answer.feedback ?? `User denied ${tool}(${value}).` };
  }
  if (answer.answer === 'session' || answer.answer === 'project') {
    o.permissions.remember?.(ctx.sessionId, answer, {
      ruleKey: result.ruleKey ?? tool,
      pattern: answer.pattern ?? result.suggestedPattern ?? value,
    });
  }
  return { allowed: true };
}

export class MentionResolver {
  readonly #o: MentionResolverOptions;

  constructor(options: MentionResolverOptions) {
    this.#o = options;
  }

  async resolve(inputParts: readonly Part[], ctx: ResolveMentionsContext): Promise<ResolvedMentions> {
    const out: Part[] = [];
    const warnings: string[] = [];
    const seenPaths = new Set<string>();

    for (const part of inputParts) {
      if (part.type === 'image') {
        if (!ctx.vision) {
          warnings.push('Image attachment omitted: the current model does not support vision.');
        } else {
          out.push(part);
        }
        continue;
      }

      if (part.type === 'file') {
        await this.#resolvePath(part.path, part.range, ctx, out, warnings, seenPaths);
        continue;
      }

      out.push(part);
      if (part.type === 'text') {
        for (const mention of parseMentions(part.text)) {
          if (mention.kind === 'url') {
            await this.#resolveUrl(mention.target, ctx, out, warnings);
          } else {
            await this.#resolvePath(mention.target, mention.range, ctx, out, warnings, seenPaths);
          }
        }
      }
    }

    return { parts: out, warnings };
  }

  async #resolveUrl(url: string, ctx: ResolveMentionsContext, out: Part[], warnings: string[]): Promise<void> {
    let host = url;
    try {
      host = new URL(url).hostname;
    } catch {
      warnings.push(`Invalid URL mention: ${url}`);
      return;
    }
    const auth = await authorize(this.#o, ctx, 'web_fetch', host, { url });
    if (!auth.allowed) {
      warnings.push(`Skipped @${url}: ${auth.reason ?? 'permission denied'}`);
      return;
    }
    try {
      const fetchFn = this.#o.fetch ?? globalThis.fetch;
      const res = await fetchFn(url, { ...(ctx.signal ? { signal: ctx.signal } : {}) });
      if (!res.ok) {
        warnings.push(`Failed to fetch @${url}: HTTP ${res.status}`);
        return;
      }
      const raw = await res.text();
      const truncated = raw.length > MAX_MENTION_URL_BYTES;
      const body = truncated ? `${raw.slice(0, MAX_MENTION_URL_BYTES)}\n[truncated at 100 KB]` : raw;
      out.push({
        type: 'text',
        mention: true,
        text: `<mention url="${url}">\n${escapeDelimiter(body, 'mention')}\n</mention>`,
      });
    } catch (err) {
      warnings.push(`Failed to fetch @${url}: ${(err as Error).message ?? String(err)}`);
    }
  }

  async #resolvePath(
    rawPath: string,
    range: [number, number] | undefined,
    ctx: ResolveMentionsContext,
    out: Part[],
    warnings: string[],
    seenPaths: Set<string>,
  ): Promise<void> {
    const abs = isAbsolute(rawPath) ? resolve(rawPath) : resolve(this.#o.cwd, rawPath);
    const key = `${abs}:${range ? `${range[0]}-${range[1]}` : ''}`;
    if (seenPaths.has(key)) return;
    if (!existsSync(abs)) return; // not a real path (e.g. `@scope/pkg` or decorator `@override`)
    seenPaths.add(key);

    const auth = await authorize(this.#o, ctx, 'read', abs, { path: rawPath });
    if (!auth.allowed) {
      warnings.push(`Skipped @${rawPath}: ${auth.reason ?? 'permission denied'}`);
      return;
    }

    const st = statSync(abs);
    if (st.isDirectory()) {
      const entries = readdirSync(abs, { withFileTypes: true })
        .filter((e) => e.name !== '.git')
        .sort((a, b) => a.name.localeCompare(b.name));
      const shown = entries.slice(0, MAX_MENTION_DIR_ENTRIES).map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
      const extra =
        entries.length > MAX_MENTION_DIR_ENTRIES ? `\n… (+${entries.length - MAX_MENTION_DIR_ENTRIES} more)` : '';
      out.push({
        type: 'text',
        mention: true,
        text: `<mention dir="${rawPath}">\n${shown.join('\n')}${extra}\n</mention>`,
      });
      return;
    }

    const mime = IMAGE_MIMES[extname(abs).toLowerCase()];
    if (mime) {
      if (!ctx.vision) {
        warnings.push(`Image @${rawPath} omitted: the current model does not support vision.`);
        return;
      }
      const data = readFileSync(abs).toString('base64');
      out.push({ type: 'image', data, mime });
      return;
    }

    const content = readFileSync(abs, 'utf8');
    const allLines = content.split(/\r?\n/);
    let slice: string[];
    let note = '';
    if (range) {
      const [start, end] = range;
      slice = allLines.slice(Math.max(0, start - 1), end);
    } else if (allLines.length > MAX_MENTION_LINES) {
      slice = allLines.slice(0, MAX_MENTION_LINES);
      note = `\n[Truncated: showing first ${MAX_MENTION_LINES} of ${allLines.length} lines. Use read with offset/limit for more.]`;
    } else {
      slice = allLines;
    }
    const header = range ? `${rawPath}#L${range[0]}-${range[1]}` : rawPath;
    out.push({
      type: 'text',
      mention: true,
      text: `<mention file="${header}">\n${escapeDelimiter(slice.join('\n'), 'mention')}${note}\n</mention>`,
    });
  }
}
