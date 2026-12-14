/** Tool contract ([S08] §1). Every call goes through `PermissionEngine.check()` before `execute`. */
import type { z } from 'zod';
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
  ask(q: Question): Promise<string>;
}

export interface ToolResult {
  output: string;
  meta?: Record<string, unknown>;
  isError?: boolean;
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
}

/** Identity helper that keeps the input type. */
export function defineTool<I extends z.ZodType>(def: ToolDef<I>): ToolDef<I> {
  return def;
}
