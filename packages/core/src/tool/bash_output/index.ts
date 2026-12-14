/** `bash_output` ([S08] §2): new output of a background command since the last call. */
import { z } from 'zod';
import { backgroundJobs } from '../bash/background.js';
import { defineTool } from '../types.js';

export const bashOutputTool = defineTool({
  name: 'bash_output',
  description:
    'Read the new output of a background command (started with bash background: true) since the last bash_output call, and whether it is still running.',
  input: z.object({ id: z.string().min(1).describe('The id bash returned, e.g. "bash_1".') }),
  category: 'read',
  readOnly: true,
  permissionKey: (i) => ({ tool: 'read', value: i.id }),
  render: (i) => ({ keyArg: i.id }),
  async execute(i, ctx) {
    const jobs = backgroundJobs(ctx.session);
    const job = jobs.get(i.id);
    if (job === undefined) {
      const known = jobs.ids();
      return {
        output: `No background command "${i.id}".${known.length ? ` Known: ${known.join(', ')}.` : ''}`,
        isError: true,
      };
    }
    const { text, dropped } = jobs.readNew(job);
    const status = job.exited ? `exited with code ${job.exitCode ?? 'unknown'}` : 'still running';
    const lost = dropped ? `(${dropped} older characters were dropped; only the last 1 MB is kept.)\n` : '';
    const body = text.replace(/\n+$/, '') || '(no new output)';
    return { output: `${lost}${body}\n(${job.id} is ${status})` };
  },
});
