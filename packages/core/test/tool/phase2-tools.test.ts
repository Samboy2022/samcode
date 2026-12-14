import { describe, expect, it } from 'vitest';
import { bashTool } from '../../src/tool/bash/index.js';
import type { ToolContext } from '../../src/tool/types.js';
import { tempProject } from '../fixtures.js';

const ctx = (cwd: string, out: string[] = []): ToolContext =>
  ({
    cwd,
    signal: new AbortController().signal,
    onOutput: (c: string) => out.push(c),
    ask: async () => '',
  }) as unknown as ToolContext;

describe('temporary Phase 2 bash tool (read/edit have their own suites)', () => {
  it('bash: output streamed, exit code reported', async () => {
    const p = tempProject();
    const out: string[] = [];
    const ok = await bashTool.execute({ command: 'echo hi' }, ctx(p.dir, out));
    expect(ok).toEqual({ output: 'hi', isError: false, meta: { exitCode: 0 } });
    expect(out.join('')).toBe('hi\n');
    const bad = await bashTool.execute({ command: 'exit 3' }, ctx(p.dir));
    expect(bad).toEqual({ output: '(exit code 3)', isError: true, meta: { exitCode: 3 } });
  });
});
