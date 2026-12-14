/**
 * Bash splitter golden test ([S15] §3): `test/golden/bash-split/cases.json` = command line →
 * simple commands (`[p<pipeline>] text`, `^<parent>` for `$(…)`/backticks/`<(…)`), redirections
 * (`<op> <target> @<command>`) and opaque constructs. `UPDATE_GOLDEN=1` records `"__RECORD__"`.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type SplitResult, splitCommand } from '../../src/permission/bash-split.js';

const file = join(import.meta.dirname, '../golden/bash-split/cases.json');

interface Expect {
  commands: string[];
  redirects: string[];
  opaque?: string[];
}

export function summarise(r: SplitResult): Expect {
  return {
    commands: r.commands.map((c) => `[p${c.pipeline}${c.parent === undefined ? '' : ` ^${c.parent}`}] ${c.text}`),
    redirects: r.redirects.map((x) => `${x.op} ${x.target}${x.command === undefined ? '' : ` @${x.command}`}`),
    ...(r.opaque.length ? { opaque: r.opaque } : {}),
  };
}

const cases = JSON.parse(readFileSync(file, 'utf8')) as { line: string; expect: Expect | '__RECORD__' }[];

describe('bash splitter golden', () => {
  it('has at least 200 lines', () => expect(cases.length).toBeGreaterThanOrEqual(200));

  if (process.env.UPDATE_GOLDEN) {
    it('records', () => {
      writeFileSync(
        file,
        `${JSON.stringify(
          cases.map((c) => ({
            line: c.line,
            expect: c.expect === '__RECORD__' ? summarise(splitCommand(c.line)) : c.expect,
          })),
          null,
          1,
        )}\n`,
      );
    });
    return;
  }
  for (const [i, c] of cases.entries()) {
    it(`${String(i + 1).padStart(3, '0')} ${c.line.split('\n')[0]}`, () => {
      expect(summarise(splitCommand(c.line))).toEqual(c.expect);
    });
  }
});
