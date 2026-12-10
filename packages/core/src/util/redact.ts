/**
 * Secret redaction ([S05] §9, [S16] T4). Used by the logger and, later, by exports, `/bug` reports and telemetry.
 * Two layers: by key name (any field whose name looks secret) and by value pattern (known key formats).
 */

export const REDACTED = '[REDACTED]';

/** Field names whose values are always redacted. */
const SECRET_KEY = /key|token|secret|password|passwd|authorization|cookie/i;

/** Known secret formats inside free text. `\b` stops false hits like "task-abc". */
const SECRET_VALUE_PATTERNS: readonly [RegExp, string][] = [
  [/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, `Bearer ${REDACTED}`],
  [/\bsk-[A-Za-z0-9_-]+/g, REDACTED], // OpenAI, Anthropic (sk-ant-…), OpenRouter (sk-or-…), DeepSeek
  [/\bAIza[0-9A-Za-z_-]+/g, REDACTED], // Google API keys
  [/\b(?:ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]+/g, REDACTED], // GitHub tokens
  [/\bxox[abposr]-[A-Za-z0-9-]+/g, REDACTED], // Slack tokens
  [/\bgsk_[A-Za-z0-9]+/g, REDACTED], // Groq
  [/\bxai-[A-Za-z0-9]+/g, REDACTED], // xAI
];

export function redactString(text: string): string {
  let out = text;
  for (const [pattern, replacement] of SECRET_VALUE_PATTERNS) out = out.replace(pattern, replacement);
  return out;
}

export function isSecretKey(name: string): boolean {
  return SECRET_KEY.test(name);
}

/** Deep-copies `value` with secrets removed. Handles cycles, Errors, arrays and plain objects. */
export function redact(value: unknown, seen: WeakSet<object> = new WeakSet()): unknown {
  if (typeof value === 'string') return redactString(value);
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return '[Circular]';
  seen.add(value);

  if (value instanceof Error) {
    const out: Record<string, unknown> = { name: value.name, message: redactString(value.message) };
    if (value.stack) out.stack = redactString(value.stack);
    for (const [k, v] of Object.entries(value)) out[k] = isSecretKey(k) ? REDACTED : redact(v, seen);
    if (value.cause !== undefined) out.cause = redact(value.cause, seen);
    return out;
  }
  if (Array.isArray(value)) return value.map((item) => redact(item, seen));
  if (value instanceof Date) return value.toISOString();

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) out[k] = isSecretKey(k) ? REDACTED : redact(v, seen);
  return out;
}
