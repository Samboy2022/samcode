/**
 * "Always allow in project" ([S08] §3.2): write the rule to `<project>/.samcode/config.local.jsonc`
 * (comments and formatting kept) and make sure git ignores that file ([S10] §1 layer 4).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyEdits, modify, parse } from 'jsonc-parser';
import type { PermissionAction } from './rules.js';

export const LOCAL_CONFIG = join('.samcode', 'config.local.jsonc');
const IGNORE_LINE = '.samcode/config.local.jsonc';

const FORMAT = { formattingOptions: { insertSpaces: true, tabSize: 2, eol: '\n' } };

export function writeProjectRule(
  projectDir: string,
  ruleKey: string,
  pattern: string,
  action: PermissionAction = 'allow',
): string {
  const file = join(projectDir, LOCAL_CONFIG);
  mkdirSync(join(projectDir, '.samcode'), { recursive: true });
  let text = existsSync(file)
    ? readFileSync(file, 'utf8')
    : '// Local SamCode settings for this project (not committed).\n{}\n';
  const current = (parse(text) as { permission?: Record<string, unknown> } | undefined)?.permission?.[ruleKey];
  if (typeof current === 'string') {
    // `"bash": "ask"` becomes `{ "*": "ask", "<pattern>": "allow" }`
    text = applyEdits(text, modify(text, ['permission', ruleKey], { '*': current }, FORMAT));
  }
  text = applyEdits(text, modify(text, ['permission', ruleKey, pattern], action, FORMAT));
  writeFileSync(file, text.endsWith('\n') ? text : `${text}\n`);
  ensureGitignored(projectDir);
  return file;
}

export function ensureGitignored(projectDir: string): void {
  const file = join(projectDir, '.gitignore');
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  if (
    lines.includes(IGNORE_LINE) ||
    lines.includes(`/${IGNORE_LINE}`) ||
    lines.includes('.samcode/') ||
    lines.includes('.samcode')
  )
    return;
  writeFileSync(file, `${text}${text === '' || text.endsWith('\n') ? '' : '\n'}${IGNORE_LINE}\n`);
}
