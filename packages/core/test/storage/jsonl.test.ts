import { appendFileSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { JsonlWriter, readJsonl } from '../../src/storage/jsonl.js';
import { ID_PATTERN, newId, ulid } from '../../src/util/id.js';
import { tempProject } from '../fixtures.js';

describe('JSONL storage', () => {
  it('appends one line per record and reads them back', () => {
    const p = tempProject();
    const file = join(p.dir, 'deep', 'a.jsonl');
    const w = new JsonlWriter(file);
    w.append({ a: 1 });
    w.append({ b: 'two\nlines' });
    w.sync();
    w.close();
    expect(readFileSync(file, 'utf8')).toBe('{"a":1}\n{"b":"two\\nlines"}\n');
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(readJsonl(file)).toEqual({ records: [{ a: 1 }, { b: 'two\nlines' }], warnings: [] });
  });

  it('a cut last line is ignored with a warning; a bad middle line is skipped', () => {
    const p = tempProject();
    const file = join(p.dir, 's.jsonl');
    writeFileSync(file, '{"a":1}\n{"a":2}\n{"a":');
    const r = readJsonl(file);
    expect(r.records).toEqual([{ a: 1 }, { a: 2 }]);
    expect(r.warnings).toEqual([
      `${file}: ignored an incomplete last line (the previous run probably stopped while writing).`,
    ]);
    appendFileSync(file, '\n{"a":3}\n');
    expect(readJsonl(file).warnings).toEqual([`${file}:3: skipped a line that is not valid JSON.`]);
  });
});

describe('ids', () => {
  it('prefixed ULIDs that sort by time, monotonic within a millisecond', () => {
    const ids = Array.from({ length: 50 }, () => newId('msg', 1_700_000_000_000));
    expect([...ids].sort()).toEqual(ids);
    expect(new Set(ids).size).toBe(50);
    for (const id of ids) expect(id).toMatch(ID_PATTERN);
    expect(newId('ses', 1)).toMatch(/^ses_0000000001/);
    expect(ulid(2_000_000_000_000) > ulid(1_999_999_999_999)).toBe(true);
  });
});
