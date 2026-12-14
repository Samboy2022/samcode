/** `ask_user` ([S08] §2): ask the user a question; a dialog in the TUI, "no user available" headless. */
import { z } from 'zod';
import { defineTool } from '../types.js';

/** What `ask_user` returns when nobody can answer ([S08] §2: headless → "no user available"). */
export const NO_USER_ANSWER =
  'No user is available to answer (headless run). Continue with your best judgement and say what you assumed.';

export const askUserTool = defineTool({
  name: 'ask_user',
  description: [
    'Ask the user a question when you cannot continue well without their decision (e.g. two valid designs, missing requirements).',
    'Give options when the choices are known; the user can still type their own answer.',
    'Do not ask for things you can find out by reading the code.',
  ].join(' '),
  input: z.object({
    question: z.string().min(1).describe('The question, self-contained.'),
    options: z.array(z.string().min(1)).max(10).optional().describe('Choices to offer, most likely first.'),
    multi: z.boolean().optional().describe('Allow choosing several options. Default false.'),
  }),
  category: 'meta',
  // Waits for the user: never run beside other calls.
  readOnly: false,
  permissionKey: () => ({ tool: 'read', value: 'ask_user' }),
  render: (i, r) => ({ keyArg: i.question, ...(r && !r.isError ? { summary: r.output } : {}) }),
  async execute(i, ctx) {
    const answer = await ctx.ask({
      question: i.question,
      ...(i.options?.length ? { options: i.options } : {}),
      ...(i.multi ? { multiple: true } : {}),
    });
    if (answer === NO_USER_ANSWER) return { output: NO_USER_ANSWER };
    const text = Array.isArray(answer) ? answer.join(', ') : answer;
    if (text.trim() === '') return { output: 'The user gave no answer.' };
    return { output: Array.isArray(answer) ? `The user chose: ${text}` : `The user answered: ${text}` };
  },
});
