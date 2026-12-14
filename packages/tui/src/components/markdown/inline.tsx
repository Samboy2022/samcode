/** Inline Markdown (bold, italic, code, links, strikethrough) → Ink `<Text>` ([S03] §4). */
import { Text } from 'ink';
import type { Token, Tokens } from 'marked';
import type { ReactNode } from 'react';
import { useTheme } from '../../theme/context.js';
import type { Theme } from '../../theme/engine.js';

/** Decode the few entities marked leaves in inline text. */
export function decode(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

/** OSC 8 hyperlink around `label` (BEL-terminated; Ink treats it as zero-width). */
export function osc8(url: string, label: string): string {
  return `\u001b]8;;${url}\u0007${label}\u001b]8;;\u0007`;
}

/** Plain text of inline tokens (table widths, headings). */
export function plainText(tokens: readonly Token[] | undefined): string {
  return (tokens ?? [])
    .map((t) => {
      if ('tokens' in t && t.tokens && t.type !== 'codespan') return plainText(t.tokens);
      if (t.type === 'codespan') return ` ${decode((t as Tokens.Codespan).text)} `;
      if (t.type === 'br') return '\n';
      return decode('text' in t ? String(t.text) : t.raw);
    })
    .join('');
}

export function Inline(props: { tokens: readonly Token[] | undefined; theme: Theme }): ReactNode {
  const { hyperlinks } = useTheme();
  const c = props.theme.color;
  return (props.tokens ?? []).map((t, i) => {
    const key = `${i}${t.type}`;
    switch (t.type) {
      case 'strong':
        return (
          <Text key={key} bold>
            <Inline tokens={(t as Tokens.Strong).tokens} theme={props.theme} />
          </Text>
        );
      case 'em':
        return (
          <Text key={key} italic color={c('md.emphasis')}>
            <Inline tokens={(t as Tokens.Em).tokens} theme={props.theme} />
          </Text>
        );
      case 'del':
        return (
          <Text key={key} strikethrough>
            <Inline tokens={(t as Tokens.Del).tokens} theme={props.theme} />
          </Text>
        );
      case 'codespan':
        return (
          <Text key={key} color={c('md.code')} backgroundColor={c('md.codeBg')}>
            {` ${decode((t as Tokens.Codespan).text)} `}
          </Text>
        );
      case 'link': {
        const l = t as Tokens.Link;
        const label = plainText(l.tokens);
        // Terminals with OSC 8 get a clickable label; others see the URL after it.
        if (hyperlinks && /^(https?|mailto|file):/i.test(l.href)) {
          return (
            <Text key={key} color={c('md.link')} underline>
              {osc8(l.href, label)}
            </Text>
          );
        }
        return (
          <Text key={key}>
            <Text color={c('md.link')} underline>
              {label}
            </Text>
            {label !== l.href && !l.href.startsWith('mailto:') ? (
              <Text color={c('textSubtle')}> ({l.href})</Text>
            ) : null}
          </Text>
        );
      }
      case 'image': {
        const im = t as Tokens.Image;
        return (
          <Text key={key} color={c('md.link')}>
            [image: {im.text || im.href}]
          </Text>
        );
      }
      case 'br':
        return <Text key={key}>{'\n'}</Text>;
      case 'text': {
        const tx = t as Tokens.Text;
        return tx.tokens ? (
          <Inline key={key} tokens={tx.tokens} theme={props.theme} />
        ) : (
          <Text key={key}>{decode(tx.text)}</Text>
        );
      }
      case 'escape':
        return <Text key={key}>{decode((t as Tokens.Escape).text)}</Text>;
      default:
        return <Text key={key}>{decode(t.raw)}</Text>;
    }
  });
}
