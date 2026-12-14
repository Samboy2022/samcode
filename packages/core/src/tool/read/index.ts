/** `read` ([S08] §2, [S04] S4.1): numbered lines, images, PDFs, notebooks; records the read snapshot. */
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { basename, extname, isAbsolute, relative, resolve } from 'node:path';
import { z } from 'zod';
import { defineTool, type ToolResult } from '../types.js';
import {
  describeBinary,
  IMAGE_TYPES,
  isBinary,
  MAX_IMAGE_BYTES,
  MAX_PDF_PAGES,
  notebookToText,
  pdfToText,
} from './formats.js';

export const DEFAULT_LIMIT = 2_000;
export const MAX_LINE_CHARS = 2_000;

const err = (output: string): ToolResult => ({ output, isError: true });

/** `cat -n` style: right-aligned line number, a tab, the line (cut at 2,000 chars). */
export function numberLines(
  text: string,
  offset: number,
  limit: number,
): { body: string; total: number; shown: number } {
  const lines = text.split('\n');
  if (lines.length > 1 && lines.at(-1) === '') lines.pop();
  const slice = lines.slice(offset - 1, offset - 1 + limit);
  const body = slice
    .map((line, i) => {
      const cut =
        line.length > MAX_LINE_CHARS
          ? `${line.slice(0, MAX_LINE_CHARS)}… [line cut at ${MAX_LINE_CHARS} characters]`
          : line;
      return `${String(offset + i).padStart(6)}\t${cut}`;
    })
    .join('\n');
  return { body, total: lines.length, shown: slice.length };
}

const kb = (n: number) => (n < 1024 ? `${n} bytes` : `${(n / 1024).toFixed(1)} KB`);

export const readTool = defineTool({
  name: 'read',
  description: [
    'Read a file from the project. Returns lines numbered like `cat -n` (line number, tab, text).',
    `Reads up to ${DEFAULT_LIMIT} lines from \`offset\` (1-based, default 1); use offset/limit for long files.`,
    'Images (png, jpg, gif, webp) are returned as images; PDFs as text (offset/limit count pages, at most 50 per call);',
    'Jupyter notebooks as cells with outputs. Binary files are refused. Read a file before editing it.',
  ].join(' '),
  input: z.object({
    path: z.string().min(1).describe('File path, relative to the project folder (or absolute).'),
    offset: z.number().int().min(1).optional().describe('First line (or PDF page) to read, 1-based.'),
    limit: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe(`How many lines (or PDF pages) to read. Default ${DEFAULT_LIMIT}.`),
  }),
  category: 'read',
  readOnly: true,
  permissionKey: (i) => ({ tool: 'read', value: i.path }),
  affectedPaths: () => [],
  render: (i, r) => ({
    keyArg: i.path,
    ...(r && !r.isError
      ? { summary: r.output.split('\n').length > 1 ? `${r.output.split('\n').length} lines` : 'read' }
      : {}),
  }),
  async execute(i, ctx) {
    const file = isAbsolute(i.path) ? i.path : resolve(ctx.cwd, i.path);
    const shown = relative(ctx.cwd, file) || basename(file);
    let info: Awaited<ReturnType<typeof stat>>;
    try {
      info = await stat(file);
    } catch {
      return err(`File not found: ${shown}. Use glob or list to find the right path.`);
    }
    if (info.isDirectory()) return err(`${shown} is a folder. Use the list tool to see what is inside.`);
    const bytes = await readFile(file, { signal: ctx.signal });
    const hash = createHash('sha256').update(bytes).digest('hex');
    const ext = extname(file).toLowerCase();

    const mime = IMAGE_TYPES[ext];
    if (mime !== undefined) {
      if (bytes.length > MAX_IMAGE_BYTES)
        return err(`${shown} is an image of ${kb(bytes.length)}; images over 5 MB cannot be sent to the model.`);
      return {
        output: `Image ${shown} (${mime}, ${kb(bytes.length)}).`,
        attachments: [{ type: 'image', mime, data: bytes.toString('base64') }],
      };
    }

    if (ext === '.pdf') {
      const first = i.offset ?? 1;
      const count = Math.min(i.limit ?? MAX_PDF_PAGES, MAX_PDF_PAGES);
      try {
        const { text, pages } = await pdfToText(bytes, first, count);
        const last = Math.min(first + count - 1, pages);
        const more =
          last < pages ? `\n\n(Pages ${first}–${last} of ${pages}. Use offset=${last + 1} to read more.)` : '';
        return { output: `${text || '(no extractable text: the PDF may be scanned images)'}${more}` };
      } catch (e) {
        return err(`Could not read ${shown} as a PDF: ${(e as Error).message}`);
      }
    }

    let text: string;
    if (ext === '.ipynb') {
      try {
        text = notebookToText(bytes.toString('utf8'));
      } catch {
        return err(`${shown} is not a valid Jupyter notebook (JSON).`);
      }
    } else {
      if (isBinary(bytes))
        return err(
          `${shown} is a binary file (${describeBinary(bytes)}, ${kb(bytes.length)}); it cannot be shown as text.`,
        );
      text = bytes.toString('utf8').replace(/^﻿/, '');
    }
    ctx.session.recordRead(file, { mtimeMs: info.mtimeMs, hash });

    if (text === '') return { output: `(${shown} is empty)` };
    const offset = i.offset ?? 1;
    const { body, total, shown: count } = numberLines(text, offset, i.limit ?? DEFAULT_LIMIT);
    if (count === 0) return err(`${shown} has ${total} lines; offset ${offset} is past the end.`);
    const last = offset + count - 1;
    const more =
      last < total ? `\n\n(Showing lines ${offset}–${last} of ${total}. Use offset=${last + 1} to read more.)` : '';
    return { output: `${body}${more}` };
  },
});
