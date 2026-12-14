/**
 * High-risk bash patterns ([S16] T2, T5): reading secret files and sending data out. These are never
 * auto-allowed (not even by a matching allow rule or `acceptEdits`); only `auto` mode skips the ask.
 */
import type { SplitResult } from './bash-split.js';
import { matchesPattern } from './matcher.js';
import { SECRET_FILE_EXCEPTIONS, SECRET_FILE_PATTERNS } from './rules.js';
import { commandName, effectiveWords, type PathContext, resolveWord } from './words.js';

const NETWORK = new Set([
  'curl',
  'wget',
  'scp',
  'sftp',
  'rsync',
  'ftp',
  'nc',
  'ncat',
  'netcat',
  'socat',
  'telnet',
  'http',
  'https',
  'xh',
]);

export function isSecretPath(abs: string, home: string): boolean {
  const p = abs.replace(/\\/g, '/');
  const o = { home };
  if (SECRET_FILE_EXCEPTIONS.some((x) => matchesPattern('path', x, p, o))) return false;
  return SECRET_FILE_PATTERNS.some((x) => matchesPattern('path', x, p, o));
}

/** Secret files a command's words name (also `@file`, `--opt=file`). */
function secretsIn(words: readonly string[], c: PathContext): string[] {
  const out: string[] = [];
  for (const w of words.slice(1)) {
    for (const cand of [w, w.replace(/^@/, ''), w.includes('=') ? w.slice(w.indexOf('=') + 1).replace(/^@/, '') : '']) {
      if (!cand || cand.startsWith('-')) continue;
      const abs = resolveWord(cand, c);
      if (abs && isSecretPath(abs, c.home)) {
        out.push(cand);
        break;
      }
    }
  }
  return out;
}

function uploads(name: string, w: readonly string[]): boolean {
  if (name === 'curl') {
    return w.some((x, i) => {
      const next = w[i + 1] ?? '';
      if (['-T', '--upload-file'].includes(x) || x.startsWith('--upload-file=')) return true;
      if (/^(-d|--data(-binary|-raw|-urlencode)?|-F|--form|--json)$/.test(x)) return next.includes('@');
      return /^(--data(-binary|-raw|-urlencode)?|--form|--json)=.*@/.test(x) || /^-[dF]@/.test(x);
    });
  }
  if (name === 'wget') return w.some((x) => /^--(post|body)-file/.test(x));
  if (name === 'scp' || name === 'rsync' || name === 'sftp') {
    const positional = w.slice(1).filter((x) => !x.startsWith('-'));
    const last = positional.at(-1) ?? '';
    return /^[^/][^:]*:/.test(last) && !/^[a-z]+:\/\//i.test(last);
  }
  return ['nc', 'ncat', 'netcat', 'socat', 'telnet', 'ftp'].includes(name);
}

/** Why the line is high-risk, or undefined. */
export function bashRisk(split: SplitResult, c: PathContext): string | undefined {
  const cmds = split.commands.map((cmd) => ({ cmd, w: effectiveWords(cmd.words) }));
  for (const { w } of cmds) {
    const name = commandName(w[0]);
    if (NETWORK.has(name)) {
      if (uploads(name, w)) return `${name} may send local data to another computer`;
      const secrets = secretsIn(w, c);
      if (secrets.length) return `${name} uses the secret file ${secrets[0]}`;
    }
  }
  for (const { cmd, w } of cmds) {
    const secrets = secretsIn(w, c);
    for (const r of split.redirects) {
      if (r.command === split.commands.indexOf(cmd) && r.op.includes('<')) {
        const abs = resolveWord(r.target, c);
        if (abs && isSecretPath(abs, c.home)) secrets.push(r.target);
      }
    }
    if (secrets.length === 0) continue;
    const sharesPipe = cmds.some(
      (o) => o.cmd !== cmd && o.cmd.pipeline === cmd.pipeline && NETWORK.has(commandName(o.w[0])),
    );
    if (sharesPipe) return `the secret file ${secrets[0]} is piped into a network command`;
    return `reads the secret file ${secrets[0]}`;
  }
  return undefined;
}
