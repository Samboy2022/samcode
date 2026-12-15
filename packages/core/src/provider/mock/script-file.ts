/**
 * `SAMCODE_TEST_MODEL=mock:<script-file>` ([S15] §2, [S04] S1.4): makes the `ProviderRegistry`
 * return a `MockLanguageModel` for every model ref. The file is JSON, one entry per model call:
 *
 *   [
 *     { "tool": "write", "input": { "path": "hello.ts", "content": "…" } },
 *     [ { "tool": "read", "input": { "path": "a" } }, { "tool": "read", "input": { "path": "b" } } ],
 *     { "reasoning": "…" },
 *     { "error": 429, "retryAfter": 1 },
 *     "Done."
 *   ]
 *
 * A string is a text reply; an array is several parts in one reply; `error` is 429/500/503/529,
 * 401/403, `"context-length"` or `"network"`; `{ "hang": "partial text" }` streams the text and
 * then waits until the run is interrupted.
 */
import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import type { ModelRef } from '../../api/types.js';
import { SamCodeError } from '../../util/errors.js';
import type { ModelOverride } from '../registry.js';

const PartSchema = z.union([
  z.string(),
  z.object({ text: z.string() }).strict(),
  z.object({ reasoning: z.string() }).strict(),
  z.object({ tool: z.string(), input: z.unknown(), id: z.string().optional() }).strict(),
  z.object({ tool: z.string(), rawInput: z.string() }).strict(),
]);
const EntrySchema = z.union([
  z.object({ hang: z.string() }).strict(),
  PartSchema,
  z.array(PartSchema).min(1),
  z
    .object({
      error: z.union([
        z.literal(429),
        z.literal(500),
        z.literal(503),
        z.literal(529),
        z.literal(401),
        z.literal(403),
        z.literal('context-length'),
        z.literal('network'),
      ]),
      retryAfter: z.number().optional(),
    })
    .strict(),
]);
export const MockScriptFileSchema = z.array(EntrySchema).min(1);

export async function loadMockScript(path: string) {
  const mock = await import('./mock-model.js');
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(path, 'utf8'));
  } catch (err) {
    throw new SamCodeError('CONFIG_INVALID', `SAMCODE_TEST_MODEL: cannot read mock script ${path}.`, { cause: err });
  }
  const parsed = MockScriptFileSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new SamCodeError(
      'CONFIG_INVALID',
      `SAMCODE_TEST_MODEL: ${path}: entry ${issue?.path.join('.') ?? '?'}: ${issue?.message ?? 'invalid'}`,
    );
  }
  const toPart = (p: z.infer<typeof PartSchema>) => {
    if (typeof p === 'string') return mock.text(p);
    if ('text' in p) return mock.text(p.text);
    if ('reasoning' in p) return mock.reasoning(p.reasoning);
    if ('rawInput' in p) return mock.malformedToolCall(p.tool, p.rawInput);
    return mock.toolCall(p.tool, p.input, p.id);
  };
  return parsed.data.map((e) => {
    if (Array.isArray(e)) return mock.step(...e.map(toPart));
    if (typeof e === 'object' && 'hang' in e) return mock.hang(e.hang);
    if (typeof e === 'object' && 'error' in e) {
      if (e.error === 'context-length') return mock.contextLengthExceeded();
      if (e.error === 'network') return mock.fail({ kind: 'network' });
      if (e.error === 401 || e.error === 403) return mock.fail({ kind: 'auth', status: e.error });
      return mock.fail(
        e.retryAfter === undefined
          ? { kind: 'rate-limit', status: e.error }
          : { kind: 'rate-limit', status: e.error, retryAfterSeconds: e.retryAfter },
      );
    }
    return mock.step(toPart(e));
  });
}

/**
 * `ModelOverride` for the registry when `SAMCODE_TEST_MODEL` is `mock:<file>`; `undefined` otherwise.
 * One mock instance per process, so a multi-step run plays the whole script in order.
 */
export function testModelOverride(env: Readonly<Record<string, string | undefined>>): ModelOverride | undefined {
  const value = env.SAMCODE_TEST_MODEL;
  if (!value) return undefined;
  if (!value.startsWith('mock:')) {
    throw new SamCodeError('CONFIG_INVALID', `SAMCODE_TEST_MODEL must be "mock:<script-file>", got "${value}".`);
  }
  const file = value.slice('mock:'.length);
  let model: Promise<import('./mock-model.js').MockLanguageModel> | undefined;
  return async (ref: ModelRef) => {
    model ??= (async () => {
      const { MockLanguageModel } = await import('./mock-model.js');
      // SAMCODE_TEST_STREAM_MS: delay between streamed chunks, to test rendering while text streams.
      const delay = Number(env.SAMCODE_TEST_STREAM_MS ?? 0);
      return new MockLanguageModel(await loadMockScript(file), {
        modelId: ref,
        ...(delay > 0 ? { chunkDelayMs: delay, chunkSize: 4 } : {}),
      });
    })();
    return model;
  };
}
