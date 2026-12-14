/** Temp-dir fixtures for tool and loop tests (Task 2.6). */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export interface TempProject {
  dir: string;
  /** Absolute path of a project-relative path. */
  path(rel: string): string;
  read(rel: string): string;
  write(rel: string, content: string): void;
  cleanup(): void;
}

/** A fresh folder with the given files (`{ 'src/a.ts': '…' }`); parent folders are created. */
export function tempProject(files: Record<string, string> = {}): TempProject {
  const dir = mkdtempSync(join(tmpdir(), 'samcode-proj-'));
  const project: TempProject = {
    dir,
    path: (rel) => join(dir, rel),
    read: (rel) => readFileSync(join(dir, rel), 'utf8'),
    write: (rel, content) => {
      mkdirSync(dirname(join(dir, rel)), { recursive: true });
      writeFileSync(join(dir, rel), content);
    },
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
  for (const [rel, content] of Object.entries(files)) project.write(rel, content);
  return project;
}
