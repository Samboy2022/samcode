import { Marked, type MarkedExtension } from 'marked';
import { markedTerminal } from 'marked-terminal';
import { highlight, supportsLanguage } from 'cli-highlight';
import { extname } from 'node:path';

const cols = () => Math.max(40, (process.stdout.columns || 80) - 4);

let cached: { width: number; marked: Marked } | null = null;
function renderer(): Marked {
  const width = cols();
  if (cached?.width !== width) {
    const ext = markedTerminal({ width, reflowText: true, tab: 2, showSectionPrefix: false }) as unknown as MarkedExtension;
    cached = { width, marked: new Marked(ext) };
  }
  return cached.marked;
}

/** Markdown → ANSI-coloured terminal text (code blocks are syntax highlighted). Safe on partial/streaming input. */
export function renderMarkdown(md: string): string {
  try { return (renderer().parse(md) as string).replace(/\n+$/, ''); }
  catch { return md; }
}

const EXT_LANG: Record<string, string> = {
  '.ts': 'typescript', '.tsx': 'typescript', '.js': 'javascript', '.jsx': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript',
  '.py': 'python', '.rb': 'ruby', '.go': 'go', '.rs': 'rust', '.java': 'java', '.kt': 'kotlin', '.swift': 'swift',
  '.c': 'c', '.h': 'c', '.cpp': 'cpp', '.cs': 'csharp', '.php': 'php', '.sh': 'bash', '.zsh': 'bash',
  '.json': 'json', '.yml': 'yaml', '.yaml': 'yaml', '.toml': 'ini', '.html': 'xml', '.xml': 'xml', '.vue': 'xml',
  '.css': 'css', '.scss': 'scss', '.sql': 'sql', '.md': 'markdown', '.dart': 'dart',
};

export function languageFor(path?: string): string | undefined {
  const lang = path ? EXT_LANG[extname(path).toLowerCase()] : undefined;
  return lang && supportsLanguage(lang) ? lang : undefined;
}

/** Highlight a single line of code (used for diff lines). */
export function highlightLine(line: string, lang?: string): string {
  if (!lang) return line;
  try { return highlight(line, { language: lang, ignoreIllegals: true }); }
  catch { return line; }
}

export const diffWidth = () => Math.max(30, (process.stdout.columns || 80) - 12);
