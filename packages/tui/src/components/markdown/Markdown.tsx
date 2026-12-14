/**
 * Markdown → Ink ([S04] S6.2, [S03] §4): headings, paragraphs, lists (nested, ordered, tasks),
 * quotes, tables, rules and code blocks (bordered, language label top-right). The text is lexed with
 * `marked`; each top-level block is a memoised component keyed by its source, so while a reply
 * streams only the last (changing) block re-renders. Syntax colours in code blocks (shiki) are the
 * remaining part of Task 4.4.
 */
import { Box, Text } from 'ink';
import { Lexer, type Token, type Tokens } from 'marked';
import { memo, useEffect, useMemo, useState } from 'react';
import stringWidth from 'string-width';
import { useTheme } from '../../theme/context.js';
import type { Theme } from '../../theme/engine.js';
import type { Glyphs } from '../../theme/glyphs.js';
import { type CodeSpan, cachedHighlight, grammarFor, highlight } from './highlight.js';
import { decode, Inline, plainText } from './inline.js';

export function lex(markdown: string): Token[] {
  try {
    return new Lexer({ gfm: true }).lex(markdown);
  } catch {
    return [
      { type: 'paragraph', raw: markdown, text: markdown, tokens: [{ type: 'text', raw: markdown, text: markdown }] },
    ];
  }
}

/** Every fenced code block in `markdown`, nested ones included (as the renderer sees them). */
export function codeBlocks(markdown: string): { code: string; lang?: string }[] {
  const out: { code: string; lang?: string }[] = [];
  const walk = (tokens: readonly Token[]): void => {
    for (const t of tokens) {
      if (t.type === 'code') {
        const c = t as Tokens.Code;
        const lang = (c.lang ?? '').split(/\s/)[0];
        out.push({ code: c.text.replace(/\n$/, ''), ...(lang ? { lang } : {}) });
      } else if (t.type === 'list') for (const item of (t as Tokens.List).items) walk(item.tokens);
      else if ('tokens' in t && Array.isArray(t.tokens)) walk(t.tokens as Token[]);
    }
  };
  walk(lex(markdown));
  return out;
}

interface Ctx {
  theme: Theme;
  glyphs: Glyphs;
  width: number;
  plain: boolean;
  hyperlinks: boolean;
  lineNumbers: boolean;
}

/** Highlighted lines: from the cache at once (so `<Static>` output is coloured), else when loaded. */
function useHighlighted(code: string, lang: string): CodeSpan[][] | undefined {
  const [lines, setLines] = useState(() => cachedHighlight(code, lang));
  useEffect(() => {
    const hit = cachedHighlight(code, lang);
    if (hit || !grammarFor(lang)) return setLines(hit);
    let live = true;
    highlight(code, lang).then((l) => live && setLines(l));
    return () => {
      live = false;
    };
  }, [code, lang]);
  return lines;
}

function CodeBlock(props: { token: Tokens.Code; ctx: Ctx }) {
  const { theme, plain } = props.ctx;
  const c = theme.color;
  const lang = (props.token.lang ?? '').split(/\s/)[0] ?? '';
  const code = props.token.text.replace(/\n$/, '');
  const lines = code.split('\n');
  const spans = useHighlighted(code, lang);
  const numWidth = String(lines.length).length;
  return (
    <Box flexDirection="column" borderStyle={plain ? undefined : 'single'} borderColor={c('border')} paddingX={1}>
      {lang ? (
        <Box justifyContent="flex-end">
          <Text color={c('textSubtle')}>{lang}</Text>
        </Box>
      ) : null}
      {lines.map((l, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: code lines have no identity
        <Text key={i} color={c('md.code')} wrap="wrap">
          {props.ctx.lineNumbers ? <Text color={c('diffLineNo')}>{`${String(i + 1).padStart(numWidth)} `}</Text> : null}
          {spans?.[i]
            ? spans[i].map((s, j) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: spans have no identity
                <Text key={j} {...(s.token ? { color: c(s.token) } : {})}>
                  {s.text}
                </Text>
              ))
            : l || ' '}
        </Text>
      ))}
    </Box>
  );
}

function List(props: { token: Tokens.List; ctx: Ctx; depth: number }) {
  const { theme, glyphs } = props.ctx;
  const c = theme.color;
  const start = typeof props.token.start === 'number' ? props.token.start : 1;
  const bullets = ['•', '◦', '▪'];
  const ascii = glyphs.brand === '*';
  return (
    <Box flexDirection="column">
      {props.token.items.map((item, i) => {
        const marker = props.token.ordered
          ? `${start + i}.`
          : item.task
            ? item.checked
              ? ascii
                ? '[x]'
                : '☑'
              : ascii
                ? '[ ]'
                : '☐'
            : ascii
              ? '-'
              : (bullets[props.depth % bullets.length] ?? '•');
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: list items have no identity
          <Box key={i} flexDirection="row">
            <Text color={c('md.listMarker')}>{`${marker} `}</Text>
            <Box flexDirection="column" flexGrow={1}>
              {/* marked 18 adds its own `checkbox` token for task items; the marker above replaces it. */}
              {item.tokens
                .filter((t) => t.type !== 'checkbox')
                .map((t, j) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: blocks have no identity
                  <BlockView key={j} token={t} ctx={props.ctx} depth={props.depth + 1} tight />
                ))}
            </Box>
          </Box>
        );
      })}
    </Box>
  );
}

function Table(props: { token: Tokens.Table; ctx: Ctx }) {
  const c = props.ctx.theme.color;
  const head = props.token.header.map((h) => plainText(h.tokens));
  const rows = props.token.rows.map((r) => r.map((cell) => plainText(cell.tokens)));
  const widths = head.map((h, i) => Math.max(stringWidth(h), ...rows.map((r) => stringWidth(r[i] ?? ''))));
  const pad = (s: string, w: number, align: string | null) => {
    const gap = Math.max(0, w - stringWidth(s));
    if (align === 'right') return ' '.repeat(gap) + s;
    if (align === 'center') return ' '.repeat(Math.floor(gap / 2)) + s + ' '.repeat(Math.ceil(gap / 2));
    return s + ' '.repeat(gap);
  };
  const line = (cells: string[]) =>
    cells.map((cell, i) => pad(cell, widths[i] ?? 0, props.token.align[i] ?? null)).join('  │  ');
  return (
    <Box flexDirection="column">
      <Text bold color={c('md.heading')}>
        {line(head)}
      </Text>
      <Text color={c('border')}>{widths.map((w) => '─'.repeat(w)).join('──┼──')}</Text>
      {rows.map((r, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: table rows have no identity
        <Text key={i} color={c('text')}>
          {line(r)}
        </Text>
      ))}
    </Box>
  );
}

function BlockView(props: { token: Token; ctx: Ctx; depth?: number; tight?: boolean }) {
  const { token, ctx } = props;
  const c = ctx.theme.color;
  const depth = props.depth ?? 0;
  switch (token.type) {
    case 'heading': {
      const h = token as Tokens.Heading;
      return (
        <Box marginTop={h.depth === 1 ? 1 : 0}>
          <Text bold color={c('md.heading')} underline={h.depth === 1}>
            <Inline tokens={h.tokens} theme={ctx.theme} />
          </Text>
        </Box>
      );
    }
    case 'paragraph':
      return (
        <Text color={c('text')}>
          <Inline tokens={(token as Tokens.Paragraph).tokens} theme={ctx.theme} />
        </Text>
      );
    case 'text': {
      const t = token as Tokens.Text;
      return (
        <Text color={c('text')}>{t.tokens ? <Inline tokens={t.tokens} theme={ctx.theme} /> : decode(t.text)}</Text>
      );
    }
    case 'list':
      return <List token={token as Tokens.List} ctx={ctx} depth={depth} />;
    case 'code':
      return <CodeBlock token={token as Tokens.Code} ctx={ctx} />;
    case 'blockquote':
      return (
        <Box
          borderStyle="bold"
          borderLeft
          borderTop={false}
          borderRight={false}
          borderBottom={false}
          borderColor={c('md.quote')}
          paddingLeft={1}
          flexDirection="column"
        >
          {(token as Tokens.Blockquote).tokens.map((t, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: blocks have no identity
            <Text key={i} color={c('md.quote')} italic>
              {plainText('tokens' in t ? (t.tokens as Token[]) : [t])}
            </Text>
          ))}
        </Box>
      );
    case 'table':
      return <Table token={token as Tokens.Table} ctx={ctx} />;
    case 'hr':
      return (
        <Text color={c('border')}>{(ctx.glyphs.separator || '─').repeat(Math.max(3, Math.min(ctx.width, 60)))}</Text>
      );
    case 'space':
      return null;
    case 'html':
      return <Text color={c('textMuted')}>{token.raw.replace(/\n+$/, '')}</Text>;
    default:
      return <Text color={c('text')}>{decode(token.raw.replace(/\n+$/, ''))}</Text>;
  }
}

/** Render counter for the incremental-render test (S6.2 AC3). */
export const renderStats = { blocks: 0 };

/** One top-level block; memoised on its source so finished blocks don't re-render while streaming. */
const Block = memo(
  function Block(props: { token: Token; ctx: Ctx }) {
    renderStats.blocks++;
    return <BlockView token={props.token} ctx={props.ctx} />;
  },
  (a, b) => a.token.raw === b.token.raw && a.ctx === b.ctx,
);

export function Markdown(props: { text: string; width: number }) {
  const { theme, glyphs, plain, hyperlinks, codeLineNumbers } = useTheme();
  const ctx = useMemo<Ctx>(
    () => ({ theme, glyphs, width: props.width, plain, hyperlinks, lineNumbers: codeLineNumbers }),
    [theme, glyphs, props.width, plain, hyperlinks, codeLineNumbers],
  );
  const blocks = useMemo(() => lex(props.text).filter((t) => t.type !== 'space'), [props.text]);
  return (
    <Box flexDirection="column" gap={1}>
      {blocks.map((t, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: position is the identity; a growing last block keeps its key while it streams
        <Block key={`${i}-${t.type}`} token={t} ctx={ctx} />
      ))}
    </Box>
  );
}
