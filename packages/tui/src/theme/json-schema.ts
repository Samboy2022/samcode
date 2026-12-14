/** JSON Schema for custom theme files (`<config>/themes/<name>.json`, [S03] §3.1), for `gen:schema`. */
import { z } from 'zod';
import { ThemeFileSchema } from './tokens.js';

export const THEME_SCHEMA_URL = 'https://samcode.dev/schema/theme.json';

export function themeJsonSchema(): Record<string, unknown> {
  const schema = z.toJSONSchema(ThemeFileSchema, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>;
  return { ...schema, $id: THEME_SCHEMA_URL, title: 'SamCode theme' };
}
