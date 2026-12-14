/**
 * `PermissionEngine` ([S08] §3): every tool call resolves to allow / ask / deny (golden rule 1).
 *
 * A call is expanded into atoms — each simple command of a bash line, its redirection targets (as
 * edits), paths outside the project (`external_directory`) — and each atom is decided in order:
 * managed rules (final) → hard-deny (final) → mode (`auto`, `plan`) → merged rule layers (longest
 * pattern wins; tie → deny > ask > allow) → `acceptEdits` → session grants → high-risk upgrade.
 * The strictest atom decides the call.
 */
import { homedir } from 'node:os';
import { posix, relative, resolve, sep } from 'node:path';
import type { PermissionAnswer } from '../api/types.js';
import type { PermissionSubject } from '../tool/types.js';
import { splitCommand } from './bash-split.js';
import { hardDenyBash, protectedWriteReason } from './hard-deny.js';
import { matchesPattern, patternKind } from './matcher.js';
import { writeProjectRule } from './project-rules.js';
import { bashRisk } from './risk.js';
import {
  DEFAULT_PROTECTED_BRANCHES,
  LAYER_ORDER,
  type PermissionAction,
  type PermissionMode,
  READ_ONLY_GIT,
  type RuleLayer,
  ruleEntries,
  rulesFor,
  STRICTNESS,
} from './rules.js';
import { commandName, effectiveWords, isInside, resolveWord } from './words.js';

export type PermissionDecision =
  | { decision: 'allow' }
  | { decision: 'deny'; reason: string }
  | {
      decision: 'ask';
      suggestedPattern?: string;
      /** Rule key a "session"/"project" answer applies to (`bash`, `edit`, `external_directory`…). */
      ruleKey?: string;
      risk?: 'high';
      reason?: string;
    };

export interface PermissionCheck {
  tool: string;
  subject: PermissionSubject;
  input: unknown;
  sessionId: string;
  /** Folder relative bash paths resolve against (the session's shell folder). Default: project. */
  cwd?: string;
  /** The session's mode ([S08] §3.4); overrides the engine's `mode` option. */
  mode?: PermissionMode;
}

export interface PermissionEngine {
  check(call: PermissionCheck): Promise<PermissionDecision>;
  /** Apply an "allow for session" / "always in project" answer ([S08] §3.2). */
  remember?(sessionId: string, answer: PermissionAnswer, ask: { ruleKey: string; pattern: string }): void;
}

/** One fixed answer for every call (tests; `--permission-default` before rules existed). */
export class StubPermissionEngine implements PermissionEngine {
  constructor(readonly fallback: 'allow' | 'deny' | 'ask' = 'deny') {}

  async check(call: PermissionCheck): Promise<PermissionDecision> {
    if (this.fallback === 'allow') return { decision: 'allow' };
    if (this.fallback === 'ask') return { decision: 'ask', suggestedPattern: call.subject.value };
    return { decision: 'deny', reason: 'Denied: no user is available to approve this (--permission-default deny).' };
  }
}

export interface RuleEngineOptions {
  projectDir: string;
  layers: readonly RuleLayer[];
  home?: string;
  /** SamCode config dir; `auth*` files in it are hard-deny for writes. */
  configDir?: string;
  /** The session's mode ([S08] §3.4). Default `default`. */
  mode?: (sessionId: string) => PermissionMode;
}

interface Atom {
  tool: string;
  /** What rules match: project-relative path, absolute path outside, command text, domain… */
  value: string;
  /** Path atoms: inside the project folder. */
  inProject?: boolean;
  /** Final deny regardless of rules (hard-deny). */
  hardDeny?: string;
  /** Never auto-allowed. */
  risk?: string;
}

interface Verdict {
  action: PermissionAction;
  reason?: string;
  risk?: string;
}

const toPosix = (p: string) => (sep === '/' ? p : p.split(sep).join('/'));
const ECHO_LIKE = new Set(['echo', 'printf']);
const OPAQUE_COMMANDS = new Set(['eval', 'exec', 'source', '.']);
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh']);
const HARMLESS_TARGETS = new Set(['/dev/null', '/dev/stdout', '/dev/stderr', '/dev/tty']);

export class RulePermissionEngine implements PermissionEngine {
  readonly #o: RuleEngineOptions;
  readonly #home: string;
  #layers: RuleLayer[];
  readonly #grants = new Map<string, { tool: string; pattern: string }[]>();

  constructor(options: RuleEngineOptions) {
    this.#o = options;
    this.#home = options.home ?? homedir();
    this.#layers = [...options.layers].sort((a, b) => LAYER_ORDER.indexOf(a.name) - LAYER_ORDER.indexOf(b.name));
  }

  /** "Allow for session" ([S08] §3.2): `pattern` for `tool` is allowed in this session. */
  grant(sessionId: string, tool: string, pattern: string): void {
    const list = this.#grants.get(sessionId) ?? [];
    list.push({ tool, pattern });
    this.#grants.set(sessionId, list);
  }

  grants(sessionId: string): readonly { tool: string; pattern: string }[] {
    return this.#grants.get(sessionId) ?? [];
  }

  remember(sessionId: string, answer: PermissionAnswer, ask: { ruleKey: string; pattern: string }): void {
    if (answer.answer === 'session') this.grant(sessionId, ask.ruleKey, ask.pattern);
    if (answer.answer === 'project') {
      writeProjectRule(this.#o.projectDir, ask.ruleKey, ask.pattern, 'allow');
      // In an untrusted folder the saved rule is restricted (ignored) until trust; the user's own
      // answer still covers this session.
      this.grant(sessionId, ask.ruleKey, ask.pattern);
      this.addRule('projectLocal', ask.ruleKey, ask.pattern, 'allow');
    }
  }

  /** Add one rule to a layer in memory (creating the layer if needed). */
  addRule(layer: RuleLayer['name'], ruleKey: string, pattern: string, action: PermissionAction): void {
    const existing = this.#layers.find((l) => l.name === layer);
    const target: RuleLayer = existing ? { ...existing, rules: { ...existing.rules } } : { name: layer, rules: {} };
    const current = target.rules[ruleKey];
    const entries =
      current === undefined || typeof current === 'string'
        ? current
          ? { '*': current }
          : {}
        : { ...(current as Record<string, PermissionAction>) };
    target.rules[ruleKey] = { ...entries, [pattern]: action };
    this.#layers = [...this.#layers.filter((l) => l !== existing), target].sort(
      (a, b) => LAYER_ORDER.indexOf(a.name) - LAYER_ORDER.indexOf(b.name),
    );
  }

  /** Highest unrestricted layer's value. Restricted layers cannot add install hosts (T3). */
  #setting<K extends 'trustedInstallHosts' | 'protectedBranches'>(key: K): string[] | undefined {
    for (const l of this.#layers) {
      const v = l.rules[key];
      if (v !== undefined && !l.restricted) return v;
    }
    return undefined;
  }

  /** Restricted layers can only add protected branches, never remove the defaults (T3). */
  #protectedBranches(): string[] | undefined {
    const base = this.#setting('protectedBranches');
    const extra = this.#layers.flatMap((l) => (l.restricted ? (l.rules.protectedBranches ?? []) : []));
    if (extra.length === 0) return base;
    return [...new Set([...(base ?? DEFAULT_PROTECTED_BRANCHES), ...extra])];
  }

  async check(call: PermissionCheck): Promise<PermissionDecision> {
    const mode = call.mode ?? this.#o.mode?.(call.sessionId) ?? 'default';
    const atoms = this.#expand(call.subject, call.cwd ?? this.#o.projectDir);
    let worst: Verdict = { action: 'allow' };
    let firstAsk: Atom | undefined;
    for (const atom of atoms) {
      const v = this.#decide(atom, mode, call.sessionId);
      if (v.action === 'deny') return { decision: 'deny', reason: v.reason ?? 'Denied by a permission rule.' };
      if (v.action === 'ask') firstAsk ??= atom;
      if (STRICTNESS[v.action] > STRICTNESS[worst.action] || (v.action === worst.action && v.risk && !worst.risk))
        worst = v;
    }
    if (worst.action === 'allow') return { decision: 'allow' };
    // A high-risk ask is never covered by a grant, so offer the exact command, not a wider pattern.
    const suggestedPattern = firstAsk ? (worst.risk ? firstAsk.value : suggestPattern(firstAsk)) : undefined;
    return {
      decision: 'ask',
      ...(suggestedPattern ? { suggestedPattern } : {}),
      ...(firstAsk ? { ruleKey: firstAsk.tool } : {}),
      ...(worst.risk ? { risk: 'high' as const, reason: worst.risk } : worst.reason ? { reason: worst.reason } : {}),
    };
  }

  // — expansion —

  #expand(subject: PermissionSubject, cwd: string): Atom[] {
    const kind = patternKind(subject.tool);
    if (subject.tool === 'bash') return this.#expandBash(subject.value, cwd, 0);
    if (kind === 'path') return this.#pathAtoms(subject.tool, subject.value, this.#o.projectDir);
    return [{ tool: subject.tool, value: subject.value }];
  }

  #pathAtoms(tool: string, value: string, base: string): Atom[] {
    const abs = resolveWord(value, { cwd: base, home: this.#home }) ?? resolve(base, value);
    const inProject = isInside(abs, this.#o.projectDir);
    const shown = inProject ? toPosix(relative(this.#o.projectDir, abs)) || '.' : toPosix(abs);
    const atom: Atom = { tool, value: tool === 'external_directory' ? toPosix(abs) : shown, inProject };
    if (tool === 'edit') {
      const why = protectedWriteReason(abs, {
        cwd: base,
        home: this.#home,
        ...(this.#o.configDir ? { configDir: this.#o.configDir } : {}),
      });
      if (why) atom.hardDeny = why;
    }
    const atoms = [atom];
    if (!inProject && tool !== 'external_directory')
      atoms.push({ tool: 'external_directory', value: toPosix(abs), inProject: false });
    return atoms;
  }

  #expandBash(line: string, cwd: string, depth: number): Atom[] {
    const split = splitCommand(line);
    const ctx = {
      cwd,
      home: this.#home,
      ...(this.#o.configDir ? { configDir: this.#o.configDir } : {}),
      trustedInstallHosts: this.#setting('trustedInstallHosts') ?? [],
      ...(this.#protectedBranches() ? { protectedBranches: this.#protectedBranches() } : {}),
    };
    const hard = hardDenyBash(line, split, ctx);
    if (hard) return [{ tool: 'bash', value: line, hardDeny: hard }];
    const risk = bashRisk(split, ctx);
    const opaque = split.opaque.length
      ? `the command uses shell syntax SamCode cannot check (${split.opaque.join(', ')})`
      : undefined;
    const atoms: Atom[] = [];
    for (const cmd of split.commands) {
      const words = effectiveWords(cmd.words);
      const name = commandName(words[0]);
      const atom: Atom = { tool: 'bash', value: cmd.text };
      if (opaque) atom.risk = opaque;
      else if (OPAQUE_COMMANDS.has(name)) atom.risk = `${name} runs code SamCode cannot check`;
      else if (risk) atom.risk = risk;
      atoms.push(atom);
      // `bash -c "…"`: check the inner script too.
      const c = words.indexOf('-c');
      if (SHELLS.has(name) && c > 0 && words[c + 1] !== undefined && depth < 3)
        atoms.push(...this.#expandBash(words[c + 1] as string, cwd, depth + 1));
      if (!ECHO_LIKE.has(name)) {
        for (const w of words.slice(1)) {
          if (!/^(\/|~|\$HOME|\$\{HOME\}|\.\.(\/|$))/.test(w) || HARMLESS_TARGETS.has(w)) continue;
          const abs = resolveWord(w, ctx);
          if (abs && !isInside(abs, this.#o.projectDir))
            atoms.push({ tool: 'external_directory', value: toPosix(abs), inProject: false });
        }
      }
    }
    for (const r of split.redirects) {
      if (r.op.includes('<') || HARMLESS_TARGETS.has(r.target)) continue;
      atoms.push(...this.#pathAtoms('edit', r.target, cwd));
    }
    if (atoms.length === 0) atoms.push({ tool: 'bash', value: line.trim(), ...(opaque ? { risk: opaque } : {}) });
    return atoms;
  }

  // — decision —

  #decide(atom: Atom, mode: PermissionMode, sessionId: string): Verdict {
    const managed = this.#layers.find((l) => l.name === 'managed');
    const fromManaged = managed && this.#match([managed], atom);
    if (fromManaged) return this.#verdict(fromManaged.action, atom, fromManaged);
    if (atom.hardDeny) return { action: 'deny', reason: `Denied: ${atom.hardDeny}.` };

    if (mode === 'auto') return { action: 'allow' };
    if (mode === 'plan') {
      if (atom.tool === 'edit') return { action: 'deny', reason: 'Denied: plan mode does not change files.' };
      if (atom.tool === 'bash' && !READ_ONLY_GIT.some((p) => matchesPattern('command', p, atom.value))) {
        return { action: 'deny', reason: 'Denied: plan mode runs only read-only git commands.' };
      }
    }

    const rule = this.#match(
      this.#layers.filter((l) => l.name !== 'managed'),
      atom,
    );
    let action: PermissionAction = rule?.action ?? 'ask';
    if (mode === 'acceptEdits' && atom.tool === 'edit' && atom.inProject && action === 'ask') action = 'allow';
    if (
      action === 'ask' &&
      this.grants(sessionId).some(
        (g) =>
          g.tool === atom.tool && matchesPattern(patternKind(atom.tool), g.pattern, atom.value, { home: this.#home }),
      )
    ) {
      action = 'allow';
    }
    if (action === 'allow' && atom.risk) return { action: 'ask', risk: atom.risk };
    return this.#verdict(action, atom, rule);
  }

  #verdict(action: PermissionAction, atom: Atom, rule?: { pattern: string; layer: RuleLayer }): Verdict {
    if (action !== 'deny') return { action, ...(atom.risk && action === 'ask' ? { risk: atom.risk } : {}) };
    const where = rule
      ? `${rule.layer.name === 'builtin' ? 'built-in' : `${rule.layer.name}`} rule ${atom.tool} "${rule.pattern}"`
      : 'a permission rule';
    if (rule?.layer.name === 'builtin' && atom.tool === 'read') {
      return {
        action,
        reason: `Denied: ${atom.value} looks like a secret file (${where}). Add a permission.read rule to allow it.`,
      };
    }
    return { action, reason: `Denied by the ${where}.` };
  }

  /**
   * Layers merge per pattern (higher layers override the same pattern); restricted layers only make
   * a pattern stricter. Then the longest matching pattern wins; ties → deny > ask > allow.
   */
  #match(
    layers: readonly RuleLayer[],
    atom: Atom,
  ): { action: PermissionAction; pattern: string; layer: RuleLayer } | undefined {
    const merged = new Map<string, { action: PermissionAction; layer: RuleLayer }>();
    for (const layer of [...layers].reverse()) {
      for (const rule of rulesFor(layer.rules, atom.tool)) {
        for (const [pattern, action] of ruleEntries(rule)) {
          const current = merged.get(pattern);
          if (layer.restricted && (action === 'allow' || (current && STRICTNESS[action] < STRICTNESS[current.action])))
            continue;
          merged.set(pattern, { action, layer });
        }
      }
    }
    const kind = patternKind(atom.tool);
    let best: { action: PermissionAction; pattern: string; layer: RuleLayer } | undefined;
    for (const [pattern, { action, layer }] of merged) {
      if (!matchesPattern(kind, pattern, atom.value, { home: this.#home })) continue;
      if (
        best === undefined ||
        pattern.length > best.pattern.length ||
        (pattern.length === best.pattern.length && STRICTNESS[action] > STRICTNESS[best.action])
      ) {
        best = { action, pattern, layer };
      }
    }
    return best;
  }
}

/** The pattern "Allow for session" offers ([S08] §3.2). */
export function suggestPattern(atom: { tool: string; value: string }): string {
  if (atom.tool === 'bash') {
    const words = atom.value.split(' ');
    return words.length <= 1 ? atom.value : `${words.slice(0, 2).join(' ')}*`;
  }
  if (patternKind(atom.tool) === 'path') {
    const dir = posix.dirname(atom.value);
    return dir === '.' ? atom.value : `${dir}/**`;
  }
  return atom.value;
}
