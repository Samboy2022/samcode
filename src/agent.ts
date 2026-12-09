import Anthropic from '@anthropic-ai/sdk';
import { readFile, writeFile } from 'node:fs/promises';
import { execSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { structuredPatch } from 'diff';

// Load SamCode's own .env (next to package.json), so it works from any project folder.
try { process.loadEnvFile(join(dirname(fileURLToPath(import.meta.url)), '..', '.env')); } catch {}

// OpenRouter if OPENROUTER_API_KEY is set (via its Anthropic-compatible endpoint), otherwise Anthropic directly.
const useOpenRouter = !!process.env.OPENROUTER_API_KEY;
const client = useOpenRouter
  ? new Anthropic({ baseURL: 'https://openrouter.ai/api', apiKey: null, authToken: process.env.OPENROUTER_API_KEY })
  : new Anthropic();
export const PROVIDER: 'OpenRouter' | 'Anthropic' = useOpenRouter ? 'OpenRouter' : 'Anthropic';

const SYSTEM = 'You are a careful coding agent. Read files before editing. Keep changes small. Run tests after edits.';

const tools: Anthropic.Tool[] = [
  { name: 'read_file', description: 'Read a text file',
    input_schema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } },
  { name: 'edit_file', description: 'Replace old_text with new_text in a file. old_text must appear exactly once. Empty old_text creates the file.',
    input_schema: { type: 'object', properties: { path: { type: 'string' }, old_text: { type: 'string' }, new_text: { type: 'string' } },
      required: ['path', 'old_text', 'new_text'] } },
  { name: 'run_command', description: 'Run a shell command',
    input_schema: { type: 'object', properties: { command: { type: 'string' } }, required: ['command'] } },
];

export type DiffLine = { kind: 'add' | 'del' | 'ctx' | 'hunk'; text: string };
export type Approval = { title: string; path?: string; diff?: DiffLine[] };
export type AgentEvent =
  | { type: 'text'; text: string }            // a streamed chunk of assistant text
  | { type: 'tool'; name: string; detail: string };
type Confirm = (a: Approval) => Promise<boolean>;

export function makeDiff(path: string, before: string, after: string): DiffLine[] {
  const out: DiffLine[] = [];
  for (const h of structuredPatch(path, path, before, after, '', '', { context: 3 }).hunks) {
    out.push({ kind: 'hunk', text: `@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@` });
    for (const l of h.lines) {
      if (l.startsWith('\\')) continue; // "\ No newline at end of file"
      out.push({ kind: l[0] === '+' ? 'add' : l[0] === '-' ? 'del' : 'ctx', text: l.slice(1) });
    }
  }
  return out;
}

async function runTool(name: string, input: Record<string, string>, confirm: Confirm): Promise<string> {
  try {
    if (name === 'read_file') return await readFile(input.path, 'utf8');
    if (name === 'edit_file') {
      let before = '';
      let after: string;
      let title: string;
      if (input.old_text === '') {
        before = await readFile(input.path, 'utf8').catch(() => '');
        after = input.new_text;
        title = before ? `Overwrite ${input.path}` : `Create ${input.path}`;
      } else {
        before = await readFile(input.path, 'utf8');
        const count = before.split(input.old_text).length - 1;
        if (count !== 1) return `Error: old_text found ${count} times; it must be found exactly once.`;
        after = before.replace(input.old_text, () => input.new_text);
        title = `Edit ${input.path}`;
      }
      if (!(await confirm({ title, path: input.path, diff: makeDiff(input.path, before, after) })))
        return 'User rejected this edit. Ask what they want instead.';
      await writeFile(input.path, after);
      return 'edited';
    }
    if (name === 'run_command') {
      if (!(await confirm({ title: `Run: ${input.command}` }))) return 'User refused to run this command.';
      return execSync(input.command, { encoding: 'utf8', timeout: 120_000, stdio: 'pipe' }).slice(-10_000);
    }
    return `Unknown tool ${name}`;
  } catch (e: any) {
    return `Error: ${(e.stdout ?? '') + (e.stderr ?? '') || e.message}`.slice(-10_000);
  }
}

export async function runAgent(messages: Anthropic.MessageParam[], model: string, onEvent: (e: AgentEvent) => void, confirm: Confirm) {
  while (true) {
    const stream = client.messages.stream({ model, max_tokens: 16000, system: SYSTEM, tools, messages });
    stream.on('text', (text) => onEvent({ type: 'text', text }));
    const resp = await stream.finalMessage();
    messages.push({ role: 'assistant', content: resp.content });
    if (resp.stop_reason === 'refusal') onEvent({ type: 'text', text: '\n(The model declined this request.)' });
    if (resp.stop_reason === 'max_tokens') onEvent({ type: 'text', text: '\n(Response cut off: hit max_tokens.)' });
    if (resp.stop_reason !== 'tool_use') return;

    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const b of resp.content) {
      if (b.type !== 'tool_use') continue;
      const input = b.input as Record<string, string>;
      onEvent({ type: 'tool', name: b.name, detail: input.path ?? input.command ?? '' });
      results.push({ type: 'tool_result', tool_use_id: b.id, content: await runTool(b.name, input, confirm) });
    }
    messages.push({ role: 'user', content: results });
  }
}
