/**
 * Split a shell command line into simple commands and redirections ([S08] §3.1 "compound commands"):
 * `&&`, `||`, `;`, `&`, newlines, pipes, subshells, `{ …; }`, `$(…)`, backticks and `<(…)` / `>(…)`.
 * Quotes and escapes are removed from words; `$VAR` and `~` stay literal. Here-doc bodies are skipped.
 * Constructs we cannot judge safely (`case`, function definitions, `eval`, `exec`…) are reported in
 * `opaque`, and the engine never auto-allows those (D26).
 */

export interface SimpleCommand {
  /** Words after assignments, quotes removed. */
  words: string[];
  /** Leading `NAME=value` words. */
  assignments: string[];
  /** Normalised text rules match against: assignments + words, single spaces. */
  text: string;
  /** Commands joined by `|` share a pipeline number. */
  pipeline: number;
  /** Index of the command whose words contained this one (`$(…)`, backticks, `<(…)`). */
  parent?: number;
}

export interface Redirect {
  op: string;
  target: string;
  /** Index of the command the redirection belongs to, if any. */
  command?: number;
}

export interface SplitResult {
  commands: SimpleCommand[];
  redirects: Redirect[];
  /** Why parts of the line could not be analysed. Empty when everything was understood. */
  opaque: string[];
}

const OPERATOR_CHARS = new Set([';', '&', '|', '<', '>', '(', ')', '\n']);
const BLANK = new Set([' ', '\t', '\r']);
/** Words that start compound syntax; the command is what follows them. */
const PREFIX_KEYWORDS = new Set([
  'if',
  'then',
  'else',
  'elif',
  'do',
  'while',
  'until',
  '!',
  'time',
  '{',
  '}',
  'fi',
  'done',
]);
const OPAQUE_KEYWORDS = new Set(['case', 'esac', 'function', 'select', 'coproc']);

interface Word {
  value: string;
  /** Commands found inside the word, indexes into the result (parent set when the command is added). */
  inner: number[];
}

class Parser {
  i = 0;
  pipeline = 0;
  readonly heredocs: { delim: string; strip: boolean; expands: boolean }[] = [];

  constructor(
    readonly s: string,
    readonly out: SplitResult,
    readonly nextPipeline: () => number,
  ) {}

  get ch(): string {
    return this.s[this.i] ?? '';
  }

  /** Parse commands until end of input or an unmatched `)` (when `nested`). */
  parseList(nested: boolean): void {
    this.pipeline = this.nextPipeline();
    while (this.i < this.s.length) {
      this.skipBlanks();
      const c = this.ch;
      if (c === '') return;
      if (c === ')') {
        if (nested) return;
        this.out.opaque.push('unmatched )');
        this.i++;
        continue;
      }
      if (c === '#') {
        while (this.i < this.s.length && this.ch !== '\n') this.i++;
        continue;
      }
      if (c === '\n') {
        this.i++;
        this.skipHeredocBodies();
        this.pipeline = this.nextPipeline();
        continue;
      }
      if (c === ';' || c === '&') {
        this.i += this.s.startsWith(';;', this.i) || this.s.startsWith('&&', this.i) ? 2 : 1;
        this.pipeline = this.nextPipeline();
        continue;
      }
      if (c === '|') {
        if (this.s.startsWith('||', this.i)) {
          this.i += 2;
          this.pipeline = this.nextPipeline();
        } else this.i += this.s.startsWith('|&', this.i) ? 2 : 1;
        continue;
      }
      if (c === '(') {
        if (this.s.startsWith('((', this.i)) {
          this.i += 2;
          this.skipBalanced('(', ')', 2);
          continue;
        }
        this.i++;
        this.parseList(true);
        if (this.ch === ')') this.i++;
        else this.out.opaque.push('unclosed (');
        this.pipeline = this.nextPipeline();
        continue;
      }
      this.parseCommand();
    }
  }

  skipBlanks(): void {
    for (;;) {
      if (BLANK.has(this.ch)) this.i++;
      else if (this.s.startsWith('\\\n', this.i)) this.i += 2;
      else return;
    }
  }

  skipHeredocBodies(): void {
    while (this.heredocs.length > 0) {
      const { delim, strip, expands } = this.heredocs.shift() as { delim: string; strip: boolean; expands: boolean };
      const body: string[] = [];
      for (;;) {
        if (this.i >= this.s.length) break;
        const end = this.s.indexOf('\n', this.i);
        const line = this.s.slice(this.i, end === -1 ? this.s.length : end);
        this.i = end === -1 ? this.s.length : end + 1;
        if ((strip ? line.replace(/^\t+/, '') : line).replace(/\r$/, '') === delim) break;
        body.push(line);
      }
      // An unquoted delimiter expands `$(…)` and backticks in the body: those commands run too.
      if (expands && /\$\(|`/.test(body.join('\n'))) {
        const sub = new Parser(
          `"${body.join('\n').replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`,
          this.out,
          this.nextPipeline,
        );
        sub.readDouble({ value: '', inner: [] });
      }
    }
  }

  /** Skip to the `depth`-th matching `close`, respecting quotes. */
  skipBalanced(open: string, close: string, depth = 1): string {
    const start = this.i;
    let d = depth;
    while (this.i < this.s.length && d > 0) {
      const c = this.ch;
      if (c === '\\') this.i += 2;
      else if (c === "'")
        this.i = this.s.indexOf("'", this.i + 1) === -1 ? this.s.length : this.s.indexOf("'", this.i + 1) + 1;
      else if (c === '"') this.readDouble({ value: '', inner: [] });
      else {
        if (c === open) d++;
        else if (c === close) d--;
        this.i++;
      }
    }
    if (d > 0) this.out.opaque.push(`unclosed ${open}`);
    return this.s.slice(start, Math.max(start, this.i - 1));
  }

  /** Parse `$(…)`, `<(…)` (cursor after the `(`) into the shared result. */
  readSubstitution(word: Word): void {
    const sub = new Parser(this.s, this.out, this.nextPipeline);
    sub.i = this.i;
    const before = this.out.commands.length;
    sub.parseList(true);
    if (sub.ch === ')') sub.i++;
    else this.out.opaque.push('unclosed $(');
    this.i = sub.i;
    for (let k = before; k < this.out.commands.length; k++)
      if (this.out.commands[k]?.parent === undefined) word.inner.push(k);
  }

  readBacktick(word: Word): void {
    // cursor after the opening backtick
    const start = this.i - 1;
    let body = '';
    while (this.i < this.s.length && this.ch !== '`') {
      if (this.ch === '\\' && ['`', '\\', '$'].includes(this.s[this.i + 1] ?? '')) {
        body += this.s[this.i + 1];
        this.i += 2;
      } else body += this.s[this.i++];
    }
    if (this.ch !== '`') this.out.opaque.push('unclosed `');
    this.i++;
    word.value += this.s.slice(start, this.i);
    const before = this.out.commands.length;
    const sub = new Parser(body, this.out, this.nextPipeline);
    sub.parseList(false);
    for (let k = before; k < this.out.commands.length; k++)
      if (this.out.commands[k]?.parent === undefined) word.inner.push(k);
  }

  readDollar(word: Word): void {
    // cursor at `$`; the word keeps the expansion's source text
    const start = this.i;
    if (this.s.startsWith('$((', this.i)) {
      this.i += 3;
      this.skipBalanced('(', ')', 2);
    } else if (this.s.startsWith('$(', this.i)) {
      this.i += 2;
      this.readSubstitution(word);
    } else if (this.s.startsWith('${', this.i)) {
      this.i += 2;
      this.skipBalanced('{', '}');
    } else this.i++;
    word.value += this.s.slice(start, this.i);
  }

  readDouble(word: Word): void {
    // cursor at the opening quote
    this.i++;
    while (this.i < this.s.length && this.ch !== '"') {
      const c = this.ch;
      if (c === '\\' && ['$', '`', '"', '\\', '\n'].includes(this.s[this.i + 1] ?? '')) {
        if (this.s[this.i + 1] !== '\n') word.value += this.s[this.i + 1];
        this.i += 2;
      } else if (c === '$') this.readDollar(word);
      else if (c === '`') {
        this.i++;
        this.readBacktick(word);
      } else {
        word.value += c;
        this.i++;
      }
    }
    if (this.ch !== '"') this.out.opaque.push('unclosed "');
    this.i++;
  }

  readWord(): Word {
    const word: Word = { value: '', inner: [] };
    while (this.i < this.s.length) {
      const c = this.ch;
      if (BLANK.has(c) || OPERATOR_CHARS.has(c)) {
        // `<(` / `>(` inside a word position are process substitutions.
        if ((c === '<' || c === '>') && this.s[this.i + 1] === '(' && word.value === '') {
          this.i += 2;
          const from = this.i;
          this.readSubstitution(word);
          word.value += `${c}(${this.s.slice(from, this.i)}`;
          continue;
        }
        break;
      }
      if (c === '\\') {
        if (this.s[this.i + 1] !== '\n') word.value += this.s[this.i + 1] ?? '';
        this.i += 2;
      } else if (c === "'") {
        const end = this.s.indexOf("'", this.i + 1);
        if (end === -1) {
          this.out.opaque.push("unclosed '");
          word.value += this.s.slice(this.i + 1);
          this.i = this.s.length;
        } else {
          word.value += this.s.slice(this.i + 1, end);
          this.i = end + 1;
        }
      } else if (c === '"') this.readDouble(word);
      else if (c === '$') this.readDollar(word);
      else if (c === '`') {
        this.i++;
        this.readBacktick(word);
      } else {
        word.value += c;
        this.i++;
      }
    }
    return word;
  }

  /** A redirection operator at the cursor (with an optional fd number), or undefined. */
  redirectOp(): string | undefined {
    const m = /^(\d*)(&>>|&>|>>|>\||>&|>|<<<|<<-|<<|<>|<&|<)/.exec(this.s.slice(this.i, this.i + 6));
    if (m === null) return undefined;
    // `<(` / `>(` are process substitutions, not redirections.
    if ((m[2] === '<' || m[2] === '>') && this.s[this.i + (m[0] as string).length] === '(') return undefined;
    this.i += (m[0] as string).length;
    return m[0];
  }

  parseCommand(): void {
    const words: string[] = [];
    const assignments: string[] = [];
    const inner: number[] = [];
    const redirects: Redirect[] = [];
    let skipFor = false;
    for (;;) {
      this.skipBlanks();
      const c = this.ch;
      if (
        c === '' ||
        c === '\n' ||
        c === ';' ||
        c === '|' ||
        c === ')' ||
        (c === '&' && !this.s.startsWith('&>', this.i))
      )
        break;
      if (c === '(' && words.length === 0) break; // subshell handled by parseList
      if (c === '(' && words.length > 0) {
        // `name() { … }`: a function definition. Drop the name; the body is parsed as commands.
        this.out.opaque.push('function definition');
        this.i++;
        this.skipBalanced('(', ')');
        words.length = 0;
        continue;
      }
      const op = this.redirectOp();
      if (op !== undefined) {
        this.skipBlanks();
        const from = this.i;
        const target = this.readWord();
        inner.push(...target.inner);
        const bare = op.replace(/^\d+/, '');
        if (bare === '<<' || bare === '<<-') {
          this.heredocs.push({
            delim: target.value,
            strip: bare === '<<-',
            expands: !/['"\\]/.test(this.s.slice(from, this.i)),
          });
        } else if ((bare === '>&' || bare === '<&') && /^(\d+-?|-)$/.test(target.value)) {
          // fd duplication (`2>&1`), not a file
        } else if (bare !== '<<<') {
          redirects.push({ op, target: target.value });
        }
        continue;
      }
      if (c === '#') {
        // a comment starts at the beginning of a word
        while (this.i < this.s.length && this.ch !== '\n') this.i++;
        break;
      }
      const w = this.readWord();
      if (
        w.value === '' &&
        w.inner.length === 0 &&
        this.i < this.s.length &&
        !BLANK.has(this.ch) &&
        !OPERATOR_CHARS.has(this.ch)
      ) {
        this.i++; // defensive: never loop on an unreadable character
        continue;
      }
      // `arr=(a b)`: an array assignment
      if (words.length === 0 && /^[A-Za-z_][A-Za-z0-9_]*\+?=$/.test(w.value) && this.ch === '(') {
        this.i++;
        w.value += `(${this.skipBalanced('(', ')')})`;
      }
      inner.push(...w.inner);
      if (skipFor) continue;
      if (words.length === 0) {
        if (/^[A-Za-z_][A-Za-z0-9_]*(\[[^\]]*\])?\+?=/.test(w.value)) {
          assignments.push(w.value);
          continue;
        }
        if (PREFIX_KEYWORDS.has(w.value)) continue;
        if (w.value === 'for') {
          skipFor = true; // `for x in a b` is not a command; the body after `do` is
          continue;
        }
        if (OPAQUE_KEYWORDS.has(w.value)) {
          this.out.opaque.push(w.value);
          continue;
        }
      }
      words.push(w.value);
    }
    if (words.length === 0 && assignments.length === 0) {
      for (const r of redirects) this.out.redirects.push(r);
      return;
    }
    const index = this.out.commands.length;
    this.out.commands.push({
      words,
      assignments,
      text: [...assignments, ...words].join(' '),
      pipeline: this.pipeline,
    });
    for (const k of inner) {
      const cmd = this.out.commands[k];
      if (cmd && cmd.parent === undefined) cmd.parent = index;
    }
    for (const r of redirects) this.out.redirects.push({ ...r, command: index });
  }
}

/** Split `line` ([S08] §3.1). Never throws. */
export function splitCommand(line: string): SplitResult {
  const out: SplitResult = { commands: [], redirects: [], opaque: [] };
  let n = 0;
  const p = new Parser(line, out, () => n++);
  p.parseList(false);
  // Renumber pipelines densely in order of appearance.
  const map = new Map<number, number>();
  for (const c of out.commands) {
    if (!map.has(c.pipeline)) map.set(c.pipeline, map.size);
    c.pipeline = map.get(c.pipeline) as number;
  }
  out.opaque = [...new Set(out.opaque)];
  return out;
}
