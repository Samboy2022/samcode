/** Tool contract ([S08] §1). Every call goes through `PermissionEngine.check()` before `execute`. */
import type { z } from 'zod';
import type { ImagePart } from '../api/types.js';
import type { Session } from '../session/session.js';

export type ToolCategory = 'read' | 'edit' | 'execute' | 'network' | 'meta' | 'mcp';

/** What permission rules match against ([S08] §3.1). */
export interface PermissionSubject {
  tool: string;
  value: string;
}

export interface Question {
  question: string;
  options?: string[];
  multiple?: boolean;
}

export interface ToolContext {
  session: Session;
  cwd: string;
  signal: AbortSignal;
  onOutput(chunk: string): void;
  /** Ask the user (`ask_user`); a list when `multiple`. Headless: a "no user available" text. */
  ask(q: Question): Promise<string | string[]>;
}

export interface ToolResult {
  output: string;
  meta?: Record<string, unknown>;
  isError?: boolean;
  /** Images for vision models (SamCode extension of [S08] §1, D23). */
  attachments?: ImagePart[];
}

// biome-ignore lint/suspicious/noExplicitAny: the registry holds tools of any input type
export interface ToolDef<I extends z.ZodType = any> {
  /** snake_case, stable. */
  name: string;
  /** Model-facing; tuned by evals. */
  description: string;
  input: I;
  category: ToolCategory;
  /** true ⇒ may run in parallel with other read-only calls of the same step. */
  readOnly: boolean;
  permissionKey(input: z.infer<I>): PermissionSubject;
  affectedPaths?(input: z.infer<I>): string[];
  execute(input: z.infer<I>, ctx: ToolContext): Promise<ToolResult>;
  /** What the permission dialog shows ([S08] §3.2), e.g. the diff an edit would make. No side effects. */
  preview?(input: z.infer<I>, ctx: Pick<ToolContext, 'cwd' | 'session'>): Promise<string | undefined>;
  /** Renderer metadata for the TUI ([S05] §4): the key argument and a one-line summary. */
  render?(input: z.infer<I>, result?: ToolResult): ToolRenderInfo;
}

export interface ToolRenderInfo {
  /** The argument shown next to the tool name, e.g. a path or command. */
  keyArg: string;
  /** One line after the call ends, e.g. `+12 -3` or `exit 0 · 40 lines`. */
  summary?: string;
}

/** Tool keys permission rules may name ([S10] §4); `mcp__<server>__<tool>` is also allowed. */
export const PERMISSION_TOOL_KEYS = [
  'read',
  'edit',
  'bash',
  'web_fetch',
  'web_search',
  'task',
  'external_directory',
] as const;

/** Identity helper that keeps the input type. */
export function defineTool<I extends z.ZodType>(def: ToolDef<I>): ToolDef<I> {
  return def;
}
