import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  builtinRules,
  commandNameFromPath,
  expandCustomCommand,
  loadCustomCommands,
  RulePermissionEngine,
  StubPermissionEngine,
  toCommandInfo,
} from '../../src/index.js';

const dirs: string[] = [];
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'samcode-cmd-'));
  dirs.push(d);
  return d;
}

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('Task 6.3 — Custom slash commands (S10.3)', () => {
  it('AC2: discovers user + project commands with subfolder namespaces and front-matter', () => {
    const projectDir = tempDir();
    const configDir = tempDir();
    mkdirSync(join(configDir, 'commands'), { recursive: true });
    mkdirSync(join(projectDir, '.samcode', 'commands', 'laravel'), { recursive: true });

    writeFileSync(
      join(configDir, 'commands', 'standup.md'),
      '---\ndescription: Write a daily standup\n---\nSummarise git log.\n',
    );
    writeFileSync(
      join(projectDir, '.samcode', 'commands', 'laravel', 'migration.md'),
      [
        '---',
        'description: Create a Laravel migration',
        'agent: build',
        'model: anthropic/claude-sonnet-5-5',
        'argument-hint: <EntityName> [fields]',
        '---',
        'Create migration for $1 with $ARGUMENTS.',
      ].join('\n'),
    );

    expect(
      commandNameFromPath(
        join(projectDir, '.samcode', 'commands'),
        join(projectDir, '.samcode', 'commands', 'laravel', 'migration.md'),
      ),
    ).toBe('laravel:migration');

    const loaded = loadCustomCommands({ projectDir, configDir });
    expect(loaded.warnings).toEqual([]);
    expect(loaded.commands.map((c) => c.name).sort()).toEqual(['laravel:migration', 'standup']);

    const mig = loaded.commands.find((c) => c.name === 'laravel:migration');
    expect(mig?.agent).toBe('build');
    expect(mig?.model).toBe('anthropic/claude-sonnet-5-5');
    expect(mig?.argumentHint).toBe('<EntityName> [fields]');
    expect(mig && toCommandInfo(mig)).toEqual({
      name: 'laravel:migration',
      description: 'Create a Laravel migration (<EntityName> [fields])',
      source: 'project',
    });
  });

  it('AC1: expands $ARGUMENTS, $1..$9, !`cmd` (permission-gated), and preserves @file; blocks !cmd in untrusted folders', async () => {
    const projectDir = tempDir();
    const cmd = {
      name: 'laravel:migration',
      description: 'Migration',
      source: 'project' as const,
      filePath: join(projectDir, '.samcode/commands/laravel/migration.md'),
      template: 'Entity=$1 Args=$ARGUMENTS Out=!`echo hello-cmd` Ref=@docs/CONVENTIONS.md',
      agent: 'build',
    };

    const trustedRes = await expandCustomCommand(cmd, 'Invoice "amount:int"', {
      cwd: projectDir,
      sessionId: 'ses_1',
      mode: 'default',
      trusted: true,
      permissions: new StubPermissionEngine('allow'),
    });
    expect(trustedRes.prompt).toBe('Entity=Invoice Args=Invoice "amount:int" Out=hello-cmd Ref=@docs/CONVENTIONS.md');
    expect(trustedRes.executedCommands).toEqual([{ command: 'echo hello-cmd', output: 'hello-cmd' }]);

    // In an untrusted folder, project !`cmd` is blocked without confirmation even if bash safe-list allows `echo`
    const untrustedRes = await expandCustomCommand(cmd, 'Invoice', {
      cwd: projectDir,
      sessionId: 'ses_1',
      mode: 'default',
      trusted: false,
      permissions: new RulePermissionEngine({
        projectDir,
        layers: [{ name: 'builtin', rules: builtinRules() }],
      }),
    });
    expect(untrustedRes.prompt).toContain('command denied');
    expect(untrustedRes.executedCommands[0]?.denied).toBe(true);
  });
});
