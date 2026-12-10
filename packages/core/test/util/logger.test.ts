import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createLogger, logFileName } from '../../src/util/logger.js';
import { REDACTED, redact, redactString } from '../../src/util/redact.js';

let dir: string;
const fixed = new Date('2026-12-10T08:30:00.000Z');

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'samcode-log-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function lines(): Record<string, unknown>[] {
  const text = readFileSync(join(dir, 'samcode-2026-12-10.log'), 'utf8');
  return text
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));
}

describe('logger file output', () => {
  it('writes JSON lines to logs/samcode-YYYY-MM-DD.log (UTC)', () => {
    const log = createLogger({ dir, now: () => fixed });
    log.info('session started', { sessionId: 's1' });
    log.warn('slow step', { ms: 900 });
    expect(readdirSync(dir)).toEqual(['samcode-2026-12-10.log']);
    expect(lines()).toEqual([
      { time: '2026-12-10T08:30:00.000Z', level: 'info', msg: 'session started', sessionId: 's1' },
      { time: '2026-12-10T08:30:00.000Z', level: 'warn', msg: 'slow step', ms: 900 },
    ]);
    expect(logFileName(new Date('2026-01-02T23:59:59Z'))).toBe('samcode-2026-01-02.log');
  });

  it('respects the level threshold and child bindings', () => {
    const log = createLogger({ dir, now: () => fixed, level: 'warn' }).child({ sessionId: 's2' });
    log.debug('hidden');
    log.info('hidden');
    log.error('boom', { step: 3 });
    expect(lines()).toEqual([{ time: fixed.toISOString(), level: 'error', msg: 'boom', sessionId: 's2', step: 3 }]);
  });

  it('never throws when the log dir cannot be created', () => {
    createLogger({ dir, now: () => fixed }).info('creates the day file');
    const underAFile = join(dir, 'samcode-2026-12-10.log', 'sub'); // parent is a regular file
    expect(() => createLogger({ dir: underAFile }).error('x')).not.toThrow();
  });
});

describe('redaction (S1.5 AC2)', () => {
  it.each([
    ['sk-abc', 'key sk-abc used'],
    ['sk-or-v1-0123456789abcdef', 'openrouter sk-or-v1-0123456789abcdef'],
    ['sk-ant-api03-XYZ_xyz-123', 'anthropic sk-ant-api03-XYZ_xyz-123'],
    ['AIzaXYZ', 'google AIzaXYZ here'],
    ['Bearer xyz', 'Authorization: Bearer xyz'],
    ['ghp_abc123', 'github ghp_abc123'],
  ])('redacts %s in messages and string fields', (secret, text) => {
    const log = createLogger({ dir, now: () => fixed });
    log.info(text, { detail: text, nested: { list: [text] } });
    const raw = readFileSync(join(dir, 'samcode-2026-12-10.log'), 'utf8');
    expect(raw).not.toContain(secret.replace(/^Bearer /, ''));
    expect(raw).toContain(REDACTED);
  });

  it('redacts by key name regardless of value', () => {
    expect(
      redact({ apiKey: 'plain', token: 1, password: 'p', Authorization: 'x', clientSecret: 's', other: 'ok' }),
    ).toEqual({
      apiKey: REDACTED,
      token: REDACTED,
      password: REDACTED,
      Authorization: REDACTED,
      clientSecret: REDACTED,
      other: 'ok',
    });
  });

  it('does not redact look-alikes inside words', () => {
    expect(redactString('task-abc and risk-free and desk-top')).toBe('task-abc and risk-free and desk-top');
  });

  it('handles errors, dates and cycles', () => {
    const err = new Error('failed with sk-secret123');
    const cyclic: Record<string, unknown> = { when: fixed, err };
    cyclic.self = cyclic;
    const out = redact(cyclic) as Record<string, unknown>;
    expect(out.when).toBe(fixed.toISOString());
    expect(out.self).toBe('[Circular]');
    expect((out.err as Record<string, unknown>).message).toBe(`failed with ${REDACTED}`);
    expect(JSON.stringify(out)).not.toContain('sk-secret123');
  });
});
