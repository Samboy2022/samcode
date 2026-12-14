/**
 * `ToolRegistry`: the tools a turn may use. Temporary set for Phase 2 (Task 2.8): `read`, `edit`,
 * `bash` ported from the prototype; the full built-in set arrives in Phase 3.
 */
import { SamCodeError } from '../util/errors.js';
import { bashTool } from './bash/index.js';
import { editTool } from './edit/index.js';
import { readTool } from './read/index.js';
import type { ToolDef } from './types.js';

export class ToolRegistry {
  readonly #tools = new Map<string, ToolDef>();

  constructor(tools: readonly ToolDef[] = []) {
    for (const t of tools) this.register(t);
  }

  register(tool: ToolDef): void {
    if (this.#tools.has(tool.name)) throw new SamCodeError('INTERNAL', `Tool "${tool.name}" is registered twice.`);
    this.#tools.set(tool.name, tool);
  }

  get(name: string): ToolDef | undefined {
    return this.#tools.get(name);
  }

  list(): ToolDef[] {
    return [...this.#tools.values()];
  }
}

/** The Phase 2 tool set. */
export function defaultTools(): ToolDef[] {
  return [readTool, editTool, bashTool];
}
