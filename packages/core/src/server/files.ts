/**
 * Fuzzy file search for `GET /files?query=` ([S14] §2).
 * Respects `.gitignore` and skips common build/VCS directories.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import ignore from 'ignore';

const DEFAULT_IGNORES = ['.git', 'node_modules', 'dist', 'build', 'vendor', '.samcode-dev', '.next', 'coverage'];
const MAX_WALK_FILES = 5_000;

/** Simple case-insensitive subsequence + substring fuzzy score (higher = better, -1 = no match). */
export function fuzzyScore(candidate: string, query: string): number {
  if (!query) return 1;
  const hay = candidate.toLowerCase();
  const needle = query.toLowerCase();
  const exactIdx = hay.indexOf(needle);
  if (exactIdx !== -1) {
    const basenameIdx = hay.lastIndexOf('/') + 1;
    const bonus = exactIdx >= basenameIdx ? 100 : 50;
    return bonus + (1000 - exactIdx) - hay.length * 0.1;
  }
  let qi = 0;
  let score = 0;
  let consecutive = 0;
  for (let i = 0; i < hay.length && qi < needle.length; i++) {
    if (hay[i] === needle[qi]) {
      qi++;
      consecutive++;
      score += 5 + consecutive * 3;
    } else {
      consecutive = 0;
    }
  }
  if (qi < needle.length) return -1;
  return score - hay.length * 0.1;
}

/** Walk `projectDir` and return relative POSIX paths matching `query`, sorted by relevance. */
export function searchProjectFiles(projectDir: string, query = '', limit = 50): string[] {
  if (!existsSync(projectDir)) return [];
  const ig = ignore();
  ig.add(DEFAULT_IGNORES);
  const gitignorePath = join(projectDir, '.gitignore');
  if (existsSync(gitignorePath)) {
    try {
      ig.add(readFileSync(gitignorePath, 'utf8'));
    } catch {
      // ignore unreadable .gitignore
    }
  }

  const files: string[] = [];
  const stack: string[] = [''];
  while (stack.length > 0 && files.length < MAX_WALK_FILES) {
    const relDir = stack.pop();
    if (relDir === undefined) break;
    const absDir = relDir ? join(projectDir, relDir) : projectDir;
    let entries: import('node:fs').Dirent[];
    try {
      entries = readdirSync(absDir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const rel = relDir ? posix.join(relDir, entry.name) : entry.name;
      if (ig.ignores(entry.isDirectory() ? `${rel}/` : rel)) continue;
      if (entry.isDirectory()) {
        stack.push(rel);
      } else if (entry.isFile()) {
        files.push(rel);
        if (files.length >= MAX_WALK_FILES) break;
      }
    }
  }

  const trimmed = query.trim();
  if (!trimmed) {
    return files.sort().slice(0, limit);
  }
  return files
    .map((file) => ({ file, score: fuzzyScore(file, trimmed) }))
    .filter((item) => item.score >= 0)
    .sort((a, b) => b.score - a.score || a.file.localeCompare(b.file))
    .slice(0, limit)
    .map((item) => item.file);
}
