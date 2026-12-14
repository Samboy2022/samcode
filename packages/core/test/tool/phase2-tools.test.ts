import { describe, expect, it } from 'vitest';
import { bashTool } from '../../src/tool/bash/index.js';
import { editTool } from '../../src/tool/edit/index.js';
import { readTool } from '../../src/tool/read/index.js';
import type { ToolContext } from '../../src/tool/types.js';
import { tempProject } from '../fixtures.js';

const ctx = (cwd: string, out: string[] = []): ToolContext =>
  ({
    cwd,
    signal: new AbortController().signal,
    onOutput: (c: string) => out.push(c),
    ask: async () => '',
  }) as unknown as ToolContext;

describe('temporary Phase 2 tools', () => {
  it('read: file contents, or an error result', async () => {
    const p = tempProject({ 'a.txt': 'alpha' });
    expect(await readTool.execute({ path: 'a.txt' }, ctx(p.dir))).toEqual({ output: 'alpha' });
    expect((await readTool.execute({ path: 'missing.txt' }, ctx(p.dir))).isError).toBe(true);
    expect(readTool.permissionKey({ path: 'a.txt' })).toEqual({ tool: 'read', value: 'a.txt' });
  });

  it('edit: exactly-once replace, create with empty old_string, errors otherwise', async () => {
    const p = tempProject({ 'a.txt': 'one two two' });
    expect(await editTool.execute({ path: 'a.txt', old_string: 'one', new_string: '1' }, ctx(p.dir))).toEqual({
      output: 'Edited a.txt.',
    });
    expect(p.read('a.txt')).toBe('1 two two');
    expect(await editTool.execute({ path: 'a.txt', old_string: 'two', new_string: '2' }, ctx(p.dir))).toEqual({
      output: 'Error: old_string found 2 times; it must be found exactly once.',
      isError: true,
    });
    expect(await editTool.execute({ path: 'new/b.txt', old_string: '', new_string: '$&' }, ctx(p.dir))).toEqual({
      output: 'Wrote new/b.txt.',
    });
    expect(p.read('new/b.txt')).toBe('$&');
    expect((await editTool.execute({ path: 'nope.txt', old_string: 'x', new_string: 'y' }, ctx(p.dir))).isError).toBe(
      true,
    );
    expect(editTool.affectedPaths?.({ path: 'a.txt', old_string: '', new_string: '' })).toEqual(['a.txt']);
  });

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
