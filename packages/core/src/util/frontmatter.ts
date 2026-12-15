/**
 * Lightweight YAML front-matter parser for custom agents ([S07] §2), custom slash commands
 * ([S12] §3), and skills ([S12] §5). Supports strings, numbers, booleans, inline objects/arrays,
 * and nested indented maps without adding heavy dependencies to `@samcode-code/core`.
 */

export interface FrontMatterResult {
  data: Record<string, unknown>;
  body: string;
  hasFrontMatter: boolean;
}

function stripInlineComment(raw: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === '#' && !inSingle && !inDouble && (i === 0 || /\s/.test(raw[i - 1] ?? ''))) {
      return raw.slice(0, i).trimEnd();
    }
  }
  return raw.trim();
}

function splitTopLevel(input: string, sep: string): string[] {
  const parts: string[] = [];
  let cur = '';
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i] ?? '';
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (!inSingle && !inDouble) {
      if (ch === '{' || ch === '[') depth++;
      else if (ch === '}' || ch === ']') depth = Math.max(0, depth - 1);
      else if (ch === sep && depth === 0) {
        parts.push(cur.trim());
        cur = '';
        continue;
      }
    }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function parseScalar(raw: string): unknown {
  const s = stripInlineComment(raw).trim();
  if (s === '' || s === 'null' || s === '~') return null;
  if (s === 'true') return true;
  if (s === 'false') return false;
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  if (/^-?\d+(?:\.\d+)?$/.test(s)) return Number(s);
  if (s.startsWith('{') && s.endsWith('}')) {
    const obj: Record<string, unknown> = {};
    for (const pair of splitTopLevel(s.slice(1, -1), ',')) {
      const idx = findKeySep(pair);
      if (idx === -1) continue;
      const k = unquoteKey(pair.slice(0, idx));
      obj[k] = parseScalar(pair.slice(idx + 1));
    }
    return obj;
  }
  if (s.startsWith('[') && s.endsWith(']')) {
    return splitTopLevel(s.slice(1, -1), ',').map(parseScalar);
  }
  return s;
}

function unquoteKey(raw: string): string {
  const s = raw.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  return s;
}

function findKeySep(line: string): number {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === ':' && !inSingle && !inDouble) {
      const next = line[i + 1];
      if (next === undefined || /\s/.test(next)) return i;
    }
  }
  return -1;
}

/** Parse YAML front-matter delimited by `---` lines at the top of a Markdown file. */
export function parseFrontMatter(markdown: string): FrontMatterResult {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n([\s\S]*))?$/.exec(markdown);
  if (!match) return { data: {}, body: markdown, hasFrontMatter: false };
  const yamlBlock = match[1] ?? '';
  const body = (match[2] ?? '').trim();

  const root: Record<string, unknown> = {};
  const stack: { indent: number; obj: Record<string, unknown> }[] = [{ indent: -1, obj: root }];

  for (const rawLine of yamlBlock.split(/\r?\n/)) {
    const cleaned = stripInlineComment(rawLine);
    if (!cleaned.trim()) continue;
    const indent = rawLine.length - rawLine.trimStart().length;
    const trimmed = cleaned.trim();
    const colonIdx = findKeySep(trimmed);
    if (colonIdx === -1) continue;

    while (stack.length > 1 && indent <= (stack[stack.length - 1]?.indent ?? -1)) {
      stack.pop();
    }
    const parent = stack[stack.length - 1]?.obj ?? root;
    const key = unquoteKey(trimmed.slice(0, colonIdx));
    const rest = trimmed.slice(colonIdx + 1).trim();

    if (rest === '') {
      const child: Record<string, unknown> = {};
      parent[key] = child;
      stack.push({ indent, obj: child });
    } else {
      parent[key] = parseScalar(rest);
    }
  }

  return { data: root, body, hasFrontMatter: true };
}
