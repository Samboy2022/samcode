/**
 * Theme tokens ([S03] §2) and the theme file format ([S03] §3.1). Components use only these tokens,
 * never raw colours.
 */
import { z } from 'zod';

/** Every token a theme defines ([S03] §2), in display order. */
export const TOKEN_NAMES = [
  'bg',
  'bgPanel',
  'bgSelected',
  'border',
  'borderFocus',
  'text',
  'textMuted',
  'textSubtle',
  'primary',
  'accent',
  'success',
  'warning',
  'danger',
  'info',
  'diffAdd',
  'diffAddBg',
  'diffDel',
  'diffDelBg',
  'diffContext',
  'diffLineNo',
  'md.heading',
  'md.link',
  'md.code',
  'md.codeBg',
  'md.quote',
  'md.listMarker',
  'md.emphasis',
  'syntax.keyword',
  'syntax.string',
  'syntax.number',
  'syntax.comment',
  'syntax.function',
  'syntax.type',
  'syntax.variable',
  'syntax.operator',
  'syntax.punctuation',
  'agent.build',
  'agent.plan',
  'agent.ask',
  'agent.debug',
  'agent.review',
  'tool.read',
  'tool.edit',
  'tool.bash',
  'tool.web',
  'tool.mcp',
] as const;

export type TokenName = (typeof TOKEN_NAMES)[number];
export type ThemeTokens = Record<TokenName, string>;
export type ThemeType = 'dark' | 'light';

/** The 16 ANSI colour names Ink understands (for the `ansi` theme and 16-colour terminals). */
export const ANSI_COLORS = [
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
  'gray',
  'redBright',
  'greenBright',
  'yellowBright',
  'blueBright',
  'magentaBright',
  'cyanBright',
  'whiteBright',
] as const;

const HEX = /^#[0-9a-fA-F]{6}$/;

/** A colour value: `#RRGGBB`, an ANSI name, or `default` (the terminal's own colour). */
export const ColorValueSchema = z
  .string()
  .refine((v) => HEX.test(v) || (ANSI_COLORS as readonly string[]).includes(v) || v === 'default', {
    message: 'expected #RRGGBB, an ANSI colour name or "default"',
  });

/** Theme JSON file ([S03] §3.1). Built-in themes use the same format. */
export const ThemeFileSchema = z.object({
  $schema: z.string().optional(),
  name: z.string().regex(/^[a-z0-9][a-z0-9-]*$/, 'lower-case letters, digits and dashes'),
  type: z.enum(['dark', 'light']),
  extends: z.string().optional(),
  /** Named colours tokens may refer to. */
  defs: z.record(z.string(), ColorValueSchema).optional(),
  /** Token → hex, ANSI name or a `defs` name. */
  tokens: z.partialRecord(z.enum(TOKEN_NAMES), z.string()).optional(),
  syntax: z.object({ shiki: z.string().optional() }).optional(),
});
export type ThemeFile = z.infer<typeof ThemeFileSchema>;
