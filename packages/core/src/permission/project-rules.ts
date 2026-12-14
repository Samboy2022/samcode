/**
 * "Always allow in project" ([S08] §3.2): write the rule to `<project>/.samcode/config.local.jsonc`
 * (comments and formatting kept) and make sure git ignores that file ([S10] §1 layer 4).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyEdits, modify, type ParseError, parse, printParseErrorCode } from 'jsonc-parser';
import { z } from 'zod';
import { SamCodeError } from '../util/errors.js';
import {
  layerRules,
  type PermissionAction,
  type PermissionConfig,
  PermissionConfigSchema,
  type RuleLayer,
} from './rules.js';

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

/** Project config files, lowest first ([S10] §1 layers 5 and 4). */
const PROJECT_FILES: [RuleLayer['name'], string][] = [
  ['project', 'samcode.jsonc'],
  ['project', join('.samcode', 'config.jsonc')],
  ['projectLocal', LOCAL_CONFIG],
];

/**
 * The `permission` sections of the project's config files as engine layers. Only that key is read,
 * without `{env:…}`/`{file:…}` substitution. `ConfigService.ruleLayers()` (Task 4.1) is the main path;
 * this stays for callers that only need the rules.
 * `restricted` (untrusted folder): rules may only be stricter and `mode` is ignored ([S16] §3).
 */
export function loadProjectPermissionLayers(
  projectDir: string,
  opts: { restricted: boolean },
): { layers: RuleLayer[]; mode?: PermissionConfig['mode'] } {
  const byLayer = new Map<RuleLayer['name'], { rules: PermissionConfig; source: string }>();
  for (const [name, rel] of PROJECT_FILES) {
    const file = join(projectDir, rel);
    if (!existsSync(file)) continue;
    const rules = readPermissionSection(file);
    if (rules === undefined) continue;
    const prev = byLayer.get(name);
    // .samcode/config.jsonc over samcode.jsonc: per tool key, the later file wins.
    byLayer.set(name, { rules: { ...prev?.rules, ...rules }, source: prev ? `${prev.source}, ${file}` : file });
  }
  const layers = [...byLayer].map(([name, v]) => ({
    name,
    rules: v.rules,
    source: v.source,
    ...(opts.restricted ? { restricted: true } : {}),
  }));
  const mode = opts.restricted
    ? undefined
    : (byLayer.get('projectLocal')?.rules.mode ?? byLayer.get('project')?.rules.mode);
  return { layers, ...(mode ? { mode } : {}) };
}

function readPermissionSection(file: string): PermissionConfig | undefined {
  const text = readFileSync(file, 'utf8');
  const errors: ParseError[] = [];
  const doc = parse(text, errors, { allowTrailingComma: true }) as
    | { permission?: unknown; protectedBranches?: unknown }
    | undefined;
  const first = errors[0];
  if (first !== undefined) {
    const line = text.slice(0, first.offset).split('\n').length;
    throw new SamCodeError('CONFIG_INVALID', `${file}:${line}: ${printParseErrorCode(first.error)}`, {
      hint: 'Fix the JSONC syntax in that file.',
    });
  }
  if (doc?.permission === undefined && doc?.protectedBranches === undefined) return undefined;
  const branches = z.array(z.string()).optional().safeParse(doc.protectedBranches);
  if (!branches.success) {
    throw new SamCodeError('CONFIG_INVALID', `${file}: protectedBranches: expected a list of branch names`);
  }
  const parsed = PermissionConfigSchema.safeParse(doc.permission ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new SamCodeError(
      'CONFIG_INVALID',
      `${file}: permission.${issue?.path.join('.') ?? ''}: ${issue?.message ?? 'invalid'}`,
      {
        hint: 'See docs for the permission rule format: "tool": "allow|ask|deny" or { "pattern": "allow|ask|deny" }.',
      },
    );
  }
  return layerRules({
    permission: parsed.data,
    ...(branches.data ? { protectedBranches: branches.data } : {}),
  });
}
