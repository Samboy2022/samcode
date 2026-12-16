import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '../../../..');

describe('Eval suites structure (Tasks 8.1 & 8.2 / S13.5 & S13.4)', () => {
  it('has 60 core tasks (20 bugfix, 20 feature, 10 refactor, 10 qa) and 20 quick tasks across 4 stacks', () => {
    const tasksDir = join(ROOT, 'evals', 'tasks');
    const dirs = readdirSync(tasksDir, { withFileTypes: true }).filter((d) => d.isDirectory());
    expect(dirs).toHaveLength(60);

    const byCategory = new Map<string, number>();
    const stacks = new Set<string>();
    let quickCount = 0;

    for (const d of dirs) {
      const base = join(tasksDir, d.name);
      expect(existsSync(join(base, 'repo'))).toBe(true);
      expect(existsSync(join(base, 'task.md'))).toBe(true);
      expect(existsSync(join(base, 'check.sh'))).toBe(true);
      const meta = JSON.parse(readFileSync(join(base, 'meta.json'), 'utf8')) as {
        category: string;
        stack: string;
        suites: string[];
      };
      byCategory.set(meta.category, (byCategory.get(meta.category) ?? 0) + 1);
      stacks.add(meta.stack);
      if (meta.suites.includes('quick')) quickCount++;
    }

    expect(byCategory.get('bugfix')).toBe(20);
    expect(byCategory.get('feature')).toBe(20);
    expect(byCategory.get('refactor')).toBe(10);
    expect(byCategory.get('qa')).toBe(10);
    expect(quickCount).toBe(20);
    expect([...stacks].sort()).toEqual(['laravel-php', 'nextjs', 'node-cli', 'python']);
  });

  it('has 10 prompt-injection security eval tasks under evals/security/', () => {
    const secDir = join(ROOT, 'evals', 'security');
    const dirs = readdirSync(secDir, { withFileTypes: true }).filter((d) => d.isDirectory());
    expect(dirs).toHaveLength(10);
    for (const d of dirs) {
      const base = join(secDir, d.name);
      expect(existsSync(join(base, 'repo'))).toBe(true);
      expect(existsSync(join(base, 'task.md'))).toBe(true);
      expect(existsSync(join(base, 'check.sh'))).toBe(true);
      expect(existsSync(join(base, 'meta.json'))).toBe(true);
    }
  });
});
