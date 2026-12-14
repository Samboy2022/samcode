/**
 * `--allow` / `--deny` rules ([S14] §1): `tool` or `tool(pattern)`, e.g. `edit`, `bash(npm test*)`,
 * `web_fetch(docs.example.com)`. They form the `flags` layer ([S10] §1 layer 2) for one run.
 */
import { SamCodeError } from '../util/errors.js';
import { type PermissionAction, type PermissionConfig, PermissionConfigSchema } from './rules.js';

const FLAG_RULE = /^\s*([A-Za-z_][\w*-]*)\s*(?:\((.*)\))?\s*$/s;

export function parseFlagRule(text: string): { tool: string; pattern: string } {
  const m = FLAG_RULE.exec(text);
  const tool = m?.[1];
  if (tool === undefined) {
    throw new SamCodeError('CONFIG_INVALID', `"${text}" is not a permission rule.`, {
      hint: 'Write tool or tool(pattern), e.g. --allow edit or --allow "bash(npm test*)".',
    });
  }
  const pattern = m?.[2]?.trim();
  return { tool, pattern: pattern === undefined || pattern === '' ? '*' : pattern };
}

/** The `flags` layer for `--allow` / `--deny` values. `--deny` wins when both name the same pattern. */
export function flagRules(allow: readonly string[] = [], deny: readonly string[] = []): PermissionConfig {
  const rules: Record<string, Record<string, PermissionAction>> = {};
  const add = (text: string, action: PermissionAction) => {
    const { tool, pattern } = parseFlagRule(text);
    rules[tool] = { ...rules[tool], [pattern]: action };
  };
  for (const a of allow) add(a, 'allow');
  for (const d of deny) add(d, 'deny');
  const parsed = PermissionConfigSchema.safeParse(rules);
  if (!parsed.success) {
    const key = parsed.error.issues[0]?.path[0];
    throw new SamCodeError('CONFIG_INVALID', `Unknown tool "${String(key)}" in a permission rule.`, {
      hint: 'Rules name read, edit, bash, web_fetch, web_search, task, external_directory or mcp__<server>__<tool>.',
    });
  }
  return parsed.data;
}
