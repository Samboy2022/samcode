/**
 * Hard-deny list ([S08] §3.3, FR-4.6): denied in every mode and against any project or user rule;
 * only managed settings can override. Changing this file needs a security review (golden rule 1).
 */
import { posix } from 'node:path';
import type { SplitResult } from './bash-split.js';
import { matchesPattern, wildcardRegExp } from './matcher.js';
import { DEFAULT_PROTECTED_BRANCHES } from './rules.js';
import { commandName, effectiveWords, isInside, type PathContext, pathLikeWords, resolveWord } from './words.js';

export interface HardDenyContext extends PathContext {
  /** SamCode config dir (`auth*` inside it is protected). */
  configDir?: string;
  trustedInstallHosts?: readonly string[];
  protectedBranches?: readonly string[];
}

const INTERPRETERS = new Set([
  'sh',
  'bash',
  'zsh',
  'dash',
  'ksh',
  'fish',
  'python',
  'python3',
  'python2',
  'perl',
  'ruby',
  'node',
]);
const DOWNLOADERS = new Set(['curl', 'wget']);
const WRITERS = new Set([
  'cp',
  'mv',
  'tee',
  'ln',
  'install',
  'rsync',
  'truncate',
  'touch',
  'mkdir',
  'rm',
  'chmod',
  'chown',
  'sed',
  'dd',
]);
const BLOCK_DEVICE = /^\/dev\/(sd|hd|vd|xvd|nvme|disk|rdisk|mmcblk)/;
const SAFE_DEVICES = new Set(['/dev/null', '/dev/zero', '/dev/stdout', '/dev/stderr', '/dev/tty']);

/** Protected locations for writes: `~/.ssh/`, `~/.aws/`, `<config>/auth*`. */
export function protectedWriteReason(abs: string, c: HardDenyContext): string | undefined {
  for (const dir of ['.ssh', '.aws']) {
    if (isInside(abs, posix.join(c.home, dir)) || isInside(abs, `${c.home}\\${dir}`))
      return `writing to ~/${dir}/ is on the hard-deny list`;
  }
  if (c.configDir && isInside(abs, c.configDir) && /^auth/.test(abs.slice(c.configDir.length + 1))) {
    return 'writing to SamCode’s credential store is on the hard-deny list';
  }
  return undefined;
}

function flags(words: readonly string[]): { short: string; long: string[] } {
  let short = '';
  const long: string[] = [];
  for (const w of words.slice(1)) {
    if (w.startsWith('--')) long.push(w);
    else if (w.startsWith('-') && w.length > 1) short += w.slice(1);
  }
  return { short, long };
}

function isRootish(target: string, c: HardDenyContext): boolean {
  const t = target.replace(/\/+$/, '').replace(/^\$\{HOME\}/, '$HOME') || '/';
  if (['/', '/*', '/.', '/..', '~', '~/*', '$HOME', '$HOME/*'].includes(t)) return true;
  if (t === c.home || t === `${c.home}/*`) return true;
  if ((t === '*' || t === '.' || t === './*' || t === '.*') && (c.cwd === '/' || c.cwd === c.home)) return true;
  return false;
}

function hostOf(url: string): string | undefined {
  try {
    return new URL(/^[a-z]+:\/\//i.test(url) ? url : `https://${url}`).hostname;
  } catch {
    return undefined;
  }
}

function downloadTrusted(words: readonly string[], c: HardDenyContext): boolean {
  const hosts = words
    .slice(1)
    .filter((w) => /^https?:\/\//i.test(w))
    .map(hostOf);
  if (hosts.length === 0) return false;
  const trusted = c.trustedInstallHosts ?? [];
  return hosts.every((h) => h !== undefined && trusted.some((t) => wildcardRegExp(t, 'i').test(h)));
}

function gitPushReason(words: readonly string[], c: HardDenyContext): string | undefined {
  // git [-C dir | -c k=v …] push …
  let i = 1;
  while (i < words.length && (words[i] as string).startsWith('-'))
    i += ['-C', '-c'].includes(words[i] as string) ? 2 : 1;
  if (words[i] !== 'push') return undefined;
  const rest = words.slice(i + 1);
  const shortFlags = rest.filter((w) => /^-[^-]/.test(w)).join('');
  const forced = rest.some((w) => w.startsWith('--force')) || shortFlags.includes('f');
  const positional = rest.filter((w) => !w.startsWith('-'));
  const refspecs = positional.slice(1);
  const protectedList = c.protectedBranches ?? DEFAULT_PROTECTED_BRANCHES;
  if ((forced || refspecs.some((r) => r.startsWith('+'))) && rest.includes('--mirror'))
    return 'git push --force --mirror is on the hard-deny list';
  for (const spec of refspecs) {
    const force = forced || spec.startsWith('+');
    if (!force) continue;
    const dest = (spec.includes(':') ? spec.slice(spec.indexOf(':') + 1) : spec)
      .replace(/^\+/, '')
      .replace(/^refs\/heads\//, '');
    if (protectedList.some((b) => matchesPattern('command', b, dest)))
      return `force-pushing to the protected branch "${dest}" is on the hard-deny list`;
  }
  return undefined;
}

/** Why the bash command line is hard-denied, or undefined. */
export function hardDenyBash(raw: string, split: SplitResult, c: HardDenyContext): string | undefined {
  const squashed = raw.replace(/\s+/g, '');
  if (/([\w:.]+)\(\)\{\1\|\1&\};?\1/.test(squashed)) return 'fork bombs are on the hard-deny list';

  for (const r of split.redirects) {
    if (r.op.includes('<')) continue;
    if (BLOCK_DEVICE.test(r.target)) return `writing to the disk device ${r.target} is on the hard-deny list`;
    const abs = resolveWord(r.target, c);
    const why = abs && protectedWriteReason(abs, c);
    if (why) return why;
  }

  const cmds = split.commands.map((cmd) => effectiveWords(cmd.words));
  for (const [k, w] of cmds.entries()) {
    const name = commandName(w[0]);
    const f = flags(w);
    const args = w.slice(1).filter((x) => !x.startsWith('-'));
    if (name === 'rm') {
      const recursive = /[rR]/.test(f.short) || f.long.includes('--recursive');
      if ((recursive || f.long.includes('--no-preserve-root')) && args.some((a) => isRootish(a, c))) {
        return `deleting ${args.find((a) => isRootish(a, c))} recursively is on the hard-deny list`;
      }
    }
    if (name.startsWith('mkfs')) return 'formatting a disk (mkfs) is on the hard-deny list';
    if (name === 'dd') {
      const of = w.find((x) => x.startsWith('of=/dev/'));
      if (of && !SAFE_DEVICES.has(of.slice(3))) return `dd to the device ${of.slice(3)} is on the hard-deny list`;
    }
    if (
      (name === 'chmod' || name === 'chown') &&
      (/R/.test(f.short) || f.long.includes('--recursive')) &&
      args.some((a) => a.replace(/\/+$/, '') === '' || a === '/')
    ) {
      return `recursive ${name} on / is on the hard-deny list`;
    }
    if (name === 'git') {
      const why = gitPushReason(w, c);
      if (why) return why;
    }
    if (
      WRITERS.has(name) &&
      (name !== 'sed' || f.short.includes('i') || f.long.some((l) => l.startsWith('--in-place')))
    ) {
      for (const p of pathLikeWords(w)) {
        const abs = resolveWord(p.startsWith('of=') ? p.slice(3) : p, c);
        const why = abs && protectedWriteReason(abs, c);
        if (why) return why;
      }
    }
    // curl … | sh — the downloader comes before an interpreter in the same pipeline
    if (INTERPRETERS.has(name)) {
      const cmd = split.commands[k];
      const feeders = split.commands.filter(
        (o, j) => (j < k && o.pipeline === cmd?.pipeline && o.parent === cmd?.parent) || o.parent === k,
      );
      for (const o of feeders) {
        const ow = effectiveWords(o.words);
        if (DOWNLOADERS.has(commandName(ow[0])) && !downloadTrusted(ow, c)) {
          return `piping a download into ${name} is on the hard-deny list (add the host to permission.trustedInstallHosts to allow it)`;
        }
      }
    }
  }
  return undefined;
}
