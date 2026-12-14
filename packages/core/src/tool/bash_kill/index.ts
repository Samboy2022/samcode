/** `bash_kill` ([S08] §2): stop a background command and its child processes. */
import { z } from 'zod';
import { backgroundJobs } from '../bash/background.js';
import { defineTool } from '../types.js';

export const bashKillTool = defineTool({
  name: 'bash_kill',
  description: 'Stop a background command (and the processes it started) by the id bash returned.',
  input: z.object({ id: z.string().min(1).describe('The id bash returned, e.g. "bash_1".') }),
  category: 'execute',
  readOnly: false,
  permissionKey: (i) => ({ tool: 'bash', value: `kill ${i.id}` }),
  render: (i) => ({ keyArg: i.id }),
  async execute(i, ctx) {
    const jobs = backgroundJobs(ctx.session);
    const job = jobs.get(i.id);
    if (job === undefined) return { output: `No background command "${i.id}".`, isError: true };
    if (job.exited) return { output: `${job.id} had already exited (code ${job.exitCode ?? 'unknown'}).` };
    const exited = new Promise<void>((resolve) => job.child.once('exit', () => resolve()));
    jobs.kill(job);
    await Promise.race([exited, new Promise((r) => setTimeout(r, 4_000))]);
    return { output: job.exited ? `Stopped ${job.id}.` : `Sent a stop signal to ${job.id}; it has not exited yet.` };
  },
});
