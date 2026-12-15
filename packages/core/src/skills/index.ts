/**
 * Skills discovery ([S12] §5, [S07] §3 item 6, [S04] S11.4, FR-10.4):
 * Discovers folders containing `SKILL.md` (with `name` + `description` front-matter) from
 * `skills.paths`. Only `name` + `description` go into the system prompt; the `skill` tool
 * loads the full `SKILL.md` on demand. Compatible with standard `SKILL.md` folders from other agents.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, isAbsolute, join, resolve } from 'node:path';
import type { SkillIndexEntry } from '../context/builder.js';
import { parseFrontMatter } from '../util/frontmatter.js';

export interface SkillDef {
  name: string;
  description: string;
  dir: string;
  filePath: string;
}

export interface LoadSkillsOptions {
  projectDir: string;
  configDir?: string;
  paths?: readonly string[];
  homeDir?: string;
}

function expandPath(raw: string, projectDir: string, home: string): string {
  if (raw === '~') return home;
  if (raw.startsWith('~/') || raw.startsWith('~\\')) return join(home, raw.slice(2));
  return isAbsolute(raw) ? resolve(raw) : resolve(projectDir, raw);
}

/** Discover `SKILL.md` folders from `paths` (defaults to `<config>/skills` and `<project>/.samcode/skills`). */
export function loadSkills(options: LoadSkillsOptions): SkillDef[] {
  const home = options.homeDir ?? homedir();
  const rawPaths =
    options.paths && options.paths.length > 0
      ? options.paths
      : [
          ...(options.configDir ? [join(options.configDir, 'skills')] : []),
          join(options.projectDir, '.samcode', 'skills'),
        ];

  const byName = new Map<string, SkillDef>();
  for (const p of rawPaths) {
    const root = expandPath(p, options.projectDir, home);
    if (!existsSync(root)) continue;
    let entries: import('node:fs').Dirent[];
    try {
      entries = readdirSync(root, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      continue;
    }
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      const dir = join(root, e.name);
      const skillFile = join(dir, 'SKILL.md');
      if (!existsSync(skillFile)) continue;
      try {
        const raw = readFileSync(skillFile, 'utf8');
        const { data } = parseFrontMatter(raw);
        const name = typeof data.name === 'string' && data.name.trim() ? data.name.trim() : basename(dir);
        const description =
          typeof data.description === 'string' && data.description.trim()
            ? data.description.trim()
            : `Skill from ${dir}`;
        byName.set(name, { name, description, dir, filePath: skillFile });
      } catch {
        // skip unreadable skill
      }
    }
  }
  return [...byName.values()];
}

export class SkillRegistry {
  readonly #skills = new Map<string, SkillDef>();

  constructor(skills: readonly SkillDef[] = []) {
    for (const s of skills) this.#skills.set(s.name, s);
  }

  /** Names and descriptions only — injected into `ContextBuilder` ([S07] §3 item 6). */
  index(): SkillIndexEntry[] {
    return [...this.#skills.values()].map((s) => ({ name: s.name, description: s.description }));
  }

  get(name: string): SkillDef | undefined {
    return this.#skills.get(name);
  }

  list(): SkillDef[] {
    return [...this.#skills.values()];
  }

  /** Load full `SKILL.md` content on demand (called by the `skill` tool). */
  loadContent(name: string): { skill: SkillDef; content: string } | undefined {
    const skill = this.#skills.get(name);
    if (!skill) return undefined;
    const content = readFileSync(skill.filePath, 'utf8');
    return { skill, content };
  }
}
