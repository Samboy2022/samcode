/**
 * `samcode agent create` ([S12] §2, [S04] S10.2 AC3):
 * Interactive (or flag-driven) generator that asks for a purpose, drafts a Markdown agent
 * with the current model, and writes it to `.samcode/agents/<name>.md` or `~/.config/samcode/agents/<name>.md`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { draftCustomAgent, type ModelRef } from '@samcode-code/core';
import { type CliContext, loadCliCore } from '../core.js';
import { findProjectRoot } from '../session-core.js';

async function askLine(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}

interface AgentIO {
  out: (text: string) => void;
  err: (text: string) => void;
}

export async function agentCreate(
  opts: { name?: string; purpose?: string; scope?: 'user' | 'project'; model?: string },
  ctx: CliContext,
  io: AgentIO,
): Promise<number> {
  const projectDir = findProjectRoot(ctx.cwd);
  const { paths, config, registry } = loadCliCore({ ...ctx, cwd: projectDir });
  const modelRef = (opts.model ?? config.model) as ModelRef | undefined;
  if (!modelRef) {
    io.err('error: no model configured. Set "model" in config or pass --model provider/model-id.\n');
    return 1;
  }

  const name = (opts.name ?? (await askLine('Agent name (e.g. laravel-architect): '))).trim();
  if (!name || !/^[a-z0-9][a-z0-9_-]*$/i.test(name)) {
    io.err('error: agent name must use letters, digits, hyphens or underscores.\n');
    return 1;
  }
  const purpose = (opts.purpose ?? (await askLine('What should this agent do? '))).trim();
  if (!purpose) {
    io.err('error: purpose is required.\n');
    return 1;
  }

  const model = await registry.getModel(modelRef);
  const content = await draftCustomAgent({ name, purpose, model });
  const dir = opts.scope === 'user' ? join(paths.config, 'agents') : join(projectDir, '.samcode', 'agents');
  const filePath = join(dir, `${name}.md`);
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, content, 'utf8');
  io.out(`Created agent "${name}" at ${filePath}\n`);
  return 0;
}
