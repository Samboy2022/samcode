/**
 * `/init` ([S04] S8.2, FR-6.6): uses the `explore` sub-agent to analyse the repository
 * (stack, build/test/lint commands, directory layout, conventions) and write a starter `AGENTS.md`.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AgentRunner } from '../agent/runner.js';
import type { ModelRef } from '../api/types.js';
import type { SessionManager } from '../session/manager.js';

export const INIT_EXPLORE_PROMPT = [
  'Explore this repository and draft a concise, accurate starter `AGENTS.md` file for AI coding agents.',
  'Inspect key files (`package.json`, `pyproject.toml`, `Cargo.toml`, `composer.json`, `go.mod`, `README.md`, CI configs, and top-level folders).',
  'Include:',
  '1. Project overview & tech stack',
  '2. Build, test, lint, and typecheck commands',
  '3. Key directories and architecture',
  '4. Coding conventions and important rules',
  'Output ONLY the Markdown contents of `AGENTS.md` (no surrounding commentary).',
].join('\n');

export interface InitRulesOptions {
  cwd: string;
  runner: AgentRunner;
  sessions: SessionManager;
  model: ModelRef;
  parentSessionId?: string;
  signal?: AbortSignal;
}

export interface InitRulesResult {
  path: string;
  content: string;
  sessionId: string;
}

/** Run the `explore` sub-agent to generate and write `<cwd>/AGENTS.md`. */
export async function initAgentsFile(options: InitRulesOptions): Promise<InitRulesResult> {
  const child = options.sessions.create({
    agent: 'explore',
    model: options.model,
    title: 'Init AGENTS.md',
    ...(options.parentSessionId ? { parentId: options.parentSessionId } : {}),
  });
  const signal = options.signal ?? new AbortController().signal;
  const turn = await options.runner.runTurn(
    child,
    { parts: [{ type: 'text', text: INIT_EXPLORE_PROMPT }], agent: 'explore', model: options.model },
    signal,
  );
  if (turn.state === 'error' && turn.error) throw turn.error;

  // Collect the final assistant text
  const lastAssistant = [...child.messages].reverse().find((m) => m.role === 'assistant');
  const raw = (lastAssistant?.parts ?? [])
    .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
    .map((p) => p.text)
    .join('\n')
    .trim();
  const content = stripMarkdownFence(raw) || '# AGENTS.md\n\nProject instructions.\n';
  const outPath = join(options.cwd, 'AGENTS.md');
  writeFileSync(outPath, `${content.trimEnd()}\n`, 'utf8');
  return { path: outPath, content, sessionId: child.id };
}

function stripMarkdownFence(text: string): string {
  const m = /^```(?:markdown|md)?\r?\n([\s\S]*?)\r?\n```\s*$/.exec(text.trim());
  return m ? (m[1] ?? '').trim() : text.trim();
}
