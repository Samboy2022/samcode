/** `todo_write` / `todo_read` ([S07] §8, [S08] §2): the session's task list, shown in the TodoPanel. */
import { z } from 'zod';
import type { TodoItem } from '../../api/types.js';
import { defineTool } from '../types.js';

const MARK: Record<TodoItem['status'], string> = { pending: '[ ]', in_progress: '[~]', completed: '[x]' };

export function formatTodos(todos: readonly TodoItem[]): string {
  if (todos.length === 0) return 'The todo list is empty.';
  return todos.map((t) => `${MARK[t.status]} ${t.content} (${t.id})`).join('\n');
}

const TodoSchema = z.object({
  id: z.string().min(1).describe('Short stable id, e.g. "1" or "tests".'),
  content: z.string().min(1).describe('What to do, as a short imperative sentence.'),
  status: z.enum(['pending', 'in_progress', 'completed']),
});

export const todoWriteTool = defineTool({
  name: 'todo_write',
  description: [
    'Replace the task list shown to the user. Use it for work with 3 or more steps:',
    'write the plan first, keep exactly one item in_progress, and mark items completed as soon as they are done.',
    'Send the whole list every time.',
  ].join(' '),
  input: z.object({ todos: z.array(TodoSchema).describe('The complete new list, in order.') }),
  category: 'meta',
  readOnly: true,
  permissionKey: () => ({ tool: 'read', value: 'todo' }),
  render: (i) => {
    const done = i.todos.filter((t) => t.status === 'completed').length;
    return { keyArg: `${done}/${i.todos.length} done` };
  },
  async execute(i, ctx) {
    const ids = new Set<string>();
    for (const t of i.todos) {
      if (ids.has(t.id)) return { output: `Todo ids must be unique; "${t.id}" appears twice.`, isError: true };
      ids.add(t.id);
    }
    ctx.session.setTodos(i.todos);
    return { output: `Todo list updated:\n${formatTodos(i.todos)}` };
  },
});

export const todoReadTool = defineTool({
  name: 'todo_read',
  description: 'Show the current task list (ids, statuses and contents).',
  input: z.object({}),
  category: 'meta',
  readOnly: true,
  permissionKey: () => ({ tool: 'read', value: 'todo' }),
  render: () => ({ keyArg: 'todos' }),
  async execute(_i, ctx) {
    return { output: formatTodos(ctx.session.todos) };
  },
});
