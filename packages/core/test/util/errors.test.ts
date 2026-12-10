import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ERROR_CODES, type ErrorCode, isSamCodeError, SamCodeError } from '../../src/util/errors.js';

const REQUIRED: ErrorCode[] = [
  'PROVIDER_UNKNOWN',
  'AUTH_FAILED',
  'CONFIG_INVALID',
  'TOOL_INPUT_INVALID',
  'FILE_STALE',
  'PERMISSION_DENIED',
  'BUDGET_EXCEEDED',
];

describe('SamCodeError (S1.5 AC1)', () => {
  it('has code, message and hint', () => {
    const err = new SamCodeError('AUTH_FAILED', 'OpenRouter rejected the key', {
      hint: 'Run samcode auth login openrouter',
    });
    expect(err.code).toBe('AUTH_FAILED');
    expect(err.message).toBe('OpenRouter rejected the key');
    expect(err.hint).toBe('Run samcode auth login openrouter');
    expect(err.name).toBe('SamCodeError');
    expect(err).toBeInstanceOf(Error);
    expect(isSamCodeError(err)).toBe(true);
    expect(isSamCodeError(new Error('x'))).toBe(false);
  });

  it('falls back to the catalogue summary and hint', () => {
    const err = new SamCodeError('FILE_STALE');
    expect(err.message).toBe(ERROR_CODES.FILE_STALE.summary);
    expect(err.hint).toBe(ERROR_CODES.FILE_STALE.hint);
  });

  it('keeps the cause and serialises to JSON without it', () => {
    const cause = new Error('ENOENT');
    const err = new SamCodeError('CONFIG_INVALID', 'bad config', { cause });
    expect(err.cause).toBe(cause);
    expect(JSON.parse(JSON.stringify(err))).toEqual({
      name: 'SamCodeError',
      code: 'CONFIG_INVALID',
      message: 'bad config',
      hint: ERROR_CODES.CONFIG_INVALID.hint,
    });
  });

  it('catalogue contains the starter codes, each with summary and hint', () => {
    for (const code of REQUIRED) {
      expect(ERROR_CODES[code].summary.length).toBeGreaterThan(10);
      expect(ERROR_CODES[code].hint.length).toBeGreaterThan(10);
    }
  });

  it('every catalogue code is documented in docs/dev/error-codes.md', () => {
    const doc = readFileSync(fileURLToPath(new URL('../../../../docs/dev/error-codes.md', import.meta.url)), 'utf8');
    for (const code of Object.keys(ERROR_CODES)) expect(doc).toContain(`\`${code}\``);
  });
});
