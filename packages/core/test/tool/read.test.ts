import { createHash } from 'node:crypto';
import { statSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { toModelMessages } from '../../src/agent/history.js';
import type { Message } from '../../src/api/types.js';
import { readTool } from '../../src/tool/read/index.js';
import { makePdf, PNG_1x1, toolEnv } from './ctx.js';

const read = (env: ReturnType<typeof toolEnv>, input: Parameters<typeof readTool.execute>[0]) =>
  readTool.execute(input, env.ctx);

describe('read — S4.1 AC1 (numbering, limits, binary, images)', () => {
  it('cat -n numbering with offset/limit and a "more" hint', async () => {
    const env = toolEnv({ 'a.ts': 'one\ntwo\nthree\nfour\n' });
    expect((await read(env, { path: 'a.ts' })).output).toBe('     1\tone\n     2\ttwo\n     3\tthree\n     4\tfour');
    expect((await read(env, { path: 'a.ts', offset: 2, limit: 2 })).output).toBe(
      '     2\ttwo\n     3\tthree\n\n(Showing lines 2–3 of 4. Use offset=4 to read more.)',
    );
    expect(await read(env, { path: 'a.ts', offset: 9 })).toEqual({
      output: 'a.ts has 4 lines; offset 9 is past the end.',
      isError: true,
    });
  });

  it('default limit is 2,000 lines; long lines cut at 2,000 chars; BOM dropped; empty files', async () => {
    const env = toolEnv({
      'big.txt': Array.from({ length: 2500 }, (_, i) => `l${i + 1}`).join('\n'),
      'wide.txt': `﻿${'x'.repeat(2500)}`,
      'empty.txt': '',
    });
    const big = (await read(env, { path: 'big.txt' })).output;
    expect(big.split('\n').filter((l) => /^\s+\d+\t/.test(l))).toHaveLength(2000);
    expect(big.endsWith('(Showing lines 1–2000 of 2500. Use offset=2001 to read more.)')).toBe(true);
    expect((await read(env, { path: 'wide.txt' })).output).toBe(
      `     1\t${'x'.repeat(2000)}… [line cut at 2000 characters]`,
    );
    expect((await read(env, { path: 'empty.txt' })).output).toBe('(empty.txt is empty)');
  });

  it('binary refused with type info; folders and missing files explained', async () => {
    const env = toolEnv();
    writeFileSync(env.project.path('app'), Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0, 1, 2, 3]));
    writeFileSync(env.project.path('blob.bin'), Buffer.from([1, 0, 2, 0]));
    expect(await read(env, { path: 'app' })).toEqual({
      output: 'app is a binary file (ELF executable, 8 bytes); it cannot be shown as text.',
      isError: true,
    });
    expect((await read(env, { path: 'blob.bin' })).output).toMatch(/binary data/);
    env.project.write('dir/x.txt', 'x');
    expect((await read(env, { path: 'dir' })).output).toBe('dir is a folder. Use the list tool to see what is inside.');
    expect((await read(env, { path: 'nope.ts' })).output).toBe(
      'File not found: nope.ts. Use glob or list to find the right path.',
    );
  });

  it('images become image attachments', async () => {
    const env = toolEnv();
    writeFileSync(env.project.path('logo.png'), PNG_1x1);
    const r = await read(env, { path: 'logo.png' });
    expect(r.output).toBe('Image logo.png (image/png, 70 bytes).');
    expect(r.attachments).toEqual([{ type: 'image', mime: 'image/png', data: PNG_1x1.toString('base64') }]);
  });

  it('PDFs → text by page (offset/limit are pages); notebooks → cells', async () => {
    const env = toolEnv();
    writeFileSync(env.project.path('doc.pdf'), makePdf(['Hello page one', 'Second page here', 'Third']));
    const all = (await read(env, { path: 'doc.pdf' })).output;
    expect(all).toBe('--- Page 1 ---\nHello page one\n\n--- Page 2 ---\nSecond page here\n\n--- Page 3 ---\nThird');
    expect((await read(env, { path: 'doc.pdf', offset: 2, limit: 1 })).output).toBe(
      '--- Page 2 ---\nSecond page here\n\n(Pages 2–2 of 3. Use offset=3 to read more.)',
    );
    env.project.write(
      'nb.ipynb',
      JSON.stringify({
        cells: [
          { cell_type: 'markdown', source: ['# Title\n'] },
          { cell_type: 'code', source: 'print(1+1)', outputs: [{ output_type: 'stream', text: ['2\n'] }] },
        ],
      }),
    );
    expect((await read(env, { path: 'nb.ipynb' })).output).toBe(
      '     1\t# %% Cell 1 [markdown]\n     2\t# Title\n     3\t# %% Cell 2 [code]\n     4\tprint(1+1)\n     5\t# Output:\n     6\t2',
    );
  });
});

describe('read — S4.1 AC4: snapshot recorded', () => {
  it('records mtime and sha256 of the bytes read', async () => {
    const env = toolEnv({ 'src/a.ts': 'export const a = 1;\n' });
    await read(env, { path: 'src/a.ts' });
    const abs = env.project.path('src/a.ts');
    expect(env.session.readSnapshot(abs)).toEqual({
      mtimeMs: statSync(abs).mtimeMs,
      hash: createHash('sha256').update('export const a = 1;\n').digest('hex'),
    });
    expect(readTool.render?.({ path: 'src/a.ts' })).toEqual({ keyArg: 'src/a.ts' });
  });
});

describe('image attachments in the model history', () => {
  const msg = (attachments: { type: 'image'; mime: string; data: string }[]): Message => ({
    id: 'msg_1',
    sessionId: 'ses_1',
    role: 'assistant',
    createdAt: '2026-12-14T00:00:00.000Z',
    agent: 'build',
    parts: [
      {
        type: 'tool_call',
        callId: 'call_1',
        tool: 'read',
        input: { path: 'a.png' },
        state: 'completed',
        output: 'Image a.png',
        attachments,
      },
    ],
  });
  const result = (m: ReturnType<typeof toModelMessages>) =>
    (m.at(-1)?.content as { output: unknown }[] | undefined)?.[0]?.output;

  it('vision models get the image as file data; others get a note', () => {
    const img = { type: 'image' as const, mime: 'image/png', data: 'AAAA' };
    expect(result(toModelMessages([msg([img])], { vision: true }))).toEqual({
      type: 'content',
      value: [
        { type: 'text', text: '<tool_output>\nImage a.png\n</tool_output>' },
        { type: 'file-data', data: 'AAAA', mediaType: 'image/png' },
      ],
    });
    expect(result(toModelMessages([msg([img])]))).toEqual({
      type: 'text',
      value:
        '<tool_output>\nImage a.png\n(This model cannot view images, so the image itself is not included.)\n</tool_output>',
    });
  });
});
