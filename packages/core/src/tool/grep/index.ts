/**
 * `grep` ([S08] §2, [S04] S4.1): ripgrep when available (located/downloaded by `util/ripgrep.ts`),
 * else a JS search with the same output. Modes files | content | count; max 200 lines / 30k chars.
 */
import { spawn } from 'node:child_process';
import { relative } from 'node:path';
import { z } from 'zod';
import { locateRipgrep } from '../../util/ripgrep.js';
import type { ToolOptions } from '../shared/options.js';
import { displayPath, resolvePath } from '../shared/paths.js';
import { DEFAULT_IGNORE } from '../shared/walk.js';
import { defineTool } from '../types.js';
import { jsSearch } from './js-search.js';
import { type GrepQuery, TYPE_EXTENSIONS } from './query.js';

export const MAX_GREP_LINES = 200;
export const MAX_GREP_CHARS = 30_000;

/** ripgrep output lines (paths relative to the project folder). */
async function* rgSearch(rg: string, q: GrepQuery, cwd: string, signal: AbortSignal): AsyncGenerator<string> {
  const args = [
    '--no-config',
    '--color=never',
    '--no-messages',
    '--hidden',
    '--no-require-git',
    '--no-heading',
    '--with-filename',
    '--sort=path',
  ];
  args.push('--glob', '!.git');
  for (const g of q.ignore) args.push('--glob', `!${g}`);
  if (q.glob) args.push('--glob', q.glob);
  if (q.type) args.push('--type', q.type);
  if (q.ignoreCase) args.push('--ignore-case');
  if (q.mode === 'files') args.push('--files-with-matches');
  else if (q.mode === 'count') args.push('--count');
  else {
    args.push(q.lineNumbers ? '--line-number' : '--no-line-number', '--max-columns=2000', '--max-columns-preview');
    if (q.context > 0) args.push(`--context=${q.context}`);
  }
  const target = relative(cwd, q.root) || '.';
  args.push('--regexp', q.pattern, '--', target);
  const child = spawn(rg, args, { cwd, signal, stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (b: Buffer) => (stderr += b.toString()));
  const exit = new Promise<number>((resolve) => child.on('close', (code) => resolve(code ?? 1)));
  child.on('error', () => {});
  let rest = '';
  try {
    for await (const chunk of child.stdout) {
      rest += (chunk as Buffer).toString('utf8');
      const lines = rest.split('\n');
      rest = lines.pop() ?? '';
      for (const l of lines) yield l.replace(/^\.\//, '');
    }
    if (rest !== '') yield rest.replace(/^\.\//, '');
  } finally {
    if (child.exitCode === null) child.kill();
  }
  const code = await exit;
  if (code === 2 && /regex|parse error/i.test(stderr))
    throw new SyntaxError(stderr.trim().split('\n').slice(-3).join(' '));
  if (code === 2 && /unrecognized file type/i.test(stderr)) throw new SyntaxError(stderr.trim());
}

export function createGrepTool(options: ToolOptions = {}) {
  return defineTool({
    name: 'grep',
    description: [
      'Search file contents with a regular expression (ripgrep syntax). Respects .gitignore and the ignore setting.',
      'output_mode: "files" (default) lists matching files; "content" shows matching lines as path:line:text',
      '(context lines use "-"); "count" shows path:count. Filter with `glob` (e.g. "*.ts") or `type` (e.g. "ts", "py").',
      `At most ${MAX_GREP_LINES} lines / ${MAX_GREP_CHARS} characters of results; narrow the search if cut.`,
    ].join(' '),
    input: z.object({
      pattern: z.string().min(1).describe('Regular expression to search for.'),
      path: z.string().optional().describe('File or folder to search. Default: the project folder.'),
      glob: z.string().optional().describe('Only files matching this glob, e.g. "*.php" or "src/**/*.ts".'),
      type: z.string().optional().describe('Only files of this type, e.g. "ts", "py", "php".'),
      output_mode: z.enum(['files', 'content', 'count']).optional().describe('Default "files".'),
      '-i': z.boolean().optional().describe('Case-insensitive.'),
      '-n': z.boolean().optional().describe('Line numbers in content mode. Default true.'),
      context: z
        .number()
        .int()
        .min(0)
        .max(20)
        .optional()
        .describe('Lines of context around each match (content mode).'),
    }),
    category: 'read',
    readOnly: true,
    permissionKey: (i) => ({ tool: 'read', value: i.path ?? '.' }),
    render: (i, r) => ({
      keyArg: i.pattern,
      ...(r && !r.isError
        ? { summary: r.output.startsWith('No matches') ? 'no matches' : `${r.output.split('\n').length} lines` }
        : {}),
    }),
    async execute(i, ctx) {
      if (i.type !== undefined && TYPE_EXTENSIONS[i.type] === undefined && !/^[a-z0-9+-]+$/.test(i.type)) {
        return { output: `Unknown file type "${i.type}".`, isError: true };
      }
      const q: GrepQuery = {
        pattern: i.pattern,
        root: resolvePath(ctx.cwd, i.path),
        mode: i.output_mode ?? 'files',
        ignoreCase: i['-i'] ?? false,
        lineNumbers: i['-n'] ?? true,
        context: i.context ?? 0,
        ...(i.glob ? { glob: i.glob } : {}),
        ...(i.type ? { type: i.type } : {}),
        ignore: options.ignore ?? DEFAULT_IGNORE,
        display: (abs) => displayPath(ctx.cwd, abs),
      };
      const rg =
        options.ripgrep !== undefined
          ? options.ripgrep || undefined
          : await locateRipgrep({
              ...(options.ripgrepDir ? { cacheDir: options.ripgrepDir } : {}),
              ...(options.fetch ? { fetch: options.fetch } : {}),
              download: !options.noDownload,
            });
      const lines: string[] = [];
      let chars = 0;
      let cut = false;
      try {
        const source = rg ? rgSearch(rg, q, ctx.cwd, ctx.signal) : jsSearch(q, ctx.signal);
        for await (const line of source) {
          if (lines.length >= MAX_GREP_LINES || chars + line.length > MAX_GREP_CHARS) {
            cut = true;
            break;
          }
          lines.push(line);
          chars += line.length + 1;
        }
      } catch (err) {
        if (err instanceof SyntaxError) return { output: `Invalid pattern: ${err.message}`, isError: true };
        throw err;
      }
      if (lines.length === 0) return { output: `No matches for ${i.pattern}.` };
      const note = cut
        ? `\n(Results cut at ${MAX_GREP_LINES} lines / ${MAX_GREP_CHARS} characters. Narrow the search with path, glob or type.)`
        : '';
      return { output: `${lines.join('\n')}${note}`, meta: { engine: rg ? 'ripgrep' : 'js' } };
    },
  });
}
