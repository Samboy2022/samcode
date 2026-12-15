/**
 * NFR-2 ([S02]): ≤ 250 MB RSS with a 200-message session. The CLI creates the session; the test
 * fills it to 200 messages (half of the replies with a 4 KB tool output, like a real coding session),
 * then a second run resumes it, answers one more prompt, and the process's resident memory is read
 * with `ps`.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Message, SessionManager } from '@samcode-code/core';
import { afterEach, describe, expect, it } from 'vitest';
import { type PtySession, sleep, startSamcode } from './pty.js';

const LIMIT_MB = 250;
const MESSAGES = 200;

const running: PtySession[] = [];
afterEach(() => {
  for (const s of running.splice(0)) s.kill();
});

function rssMb(pid: number): number {
  // `ps` reports kilobytes on macOS and Linux.
  return Number(execFileSync('ps', ['-o', 'rss=', '-p', String(pid)], { encoding: 'utf8' }).trim()) / 1024;
}

describe('NFR-2 memory (PTY)', () => {
  it.skipIf(process.platform === 'win32')(
    `stays under ${LIMIT_MB} MB RSS with ${MESSAGES} messages`,
    async () => {
      const root = mkdtempSync(join(tmpdir(), 'samcode-mem-'));
      const project = join(root, 'project');
      const config = join(root, 'config');
      for (const d of [project, config, join(root, 'home')]) mkdirSync(d);
      writeFileSync(join(config, 'config.jsonc'), JSON.stringify({ theme: 'samcode-dark' }));
      const env = (replies: string[]) => {
        const file = join(root, `script-${Math.random().toString(36).slice(2)}.json`);
        writeFileSync(file, JSON.stringify(replies));
        return {
          SAMCODE_CONFIG_DIR: config,
          SAMCODE_DATA_DIR: join(root, 'data'),
          HOME: join(root, 'home'),
          SAMCODE_TEST_MODEL: `mock:${file}`,
        };
      };

      // 1. Let the CLI create the session.
      const first = startSamcode({ cwd: project, env: env(['First reply.', 'Memory test']), args: ['-m', 'mock/m'] });
      running.push(first);
      await first.waitFor('Do you trust the files in');
      first.type('\r');
      await first.waitFor('Ask anything');
      first.type('hello');
      await sleep(250);
      first.type('\r');
      await first.waitFor('First reply.');
      await sleep(500);
      first.kill();
      await first.exited();

      // 2. Fill it to 200 messages.
      const projects = join(root, 'data', 'projects');
      const dir = readdirSync(projects)
        .map((p) => join(projects, p, 'sessions'))
        .find((d) => existsSync(d));
      expect(dir).toBeDefined();
      const mgr = new SessionManager({ dir: dir ?? '', cwd: project, samcodeVersion: 'test' });
      const id = mgr.latest()?.id ?? '';
      const session = mgr.load(id);
      const output = 'const value = computeSomething(input);\n'.repeat(100); // ~4 KB
      for (let i = session.messages.length; i < MESSAGES; i += 2) {
        const at = new Date().toISOString();
        session.addMessage({
          id: `msg_u${i}`,
          sessionId: id,
          role: 'user',
          createdAt: at,
          agent: 'build',
          parts: [{ type: 'text', text: `Please look at module ${i} and fix the failing test.` }],
        } as Message);
        session.addMessage({
          id: `msg_a${i}`,
          sessionId: id,
          role: 'assistant',
          createdAt: at,
          agent: 'build',
          model: 'mock/m',
          parts: [
            {
              type: 'tool_call',
              callId: `call_${i}`,
              tool: 'read',
              input: { path: `src/module${i}.ts` },
              state: 'completed',
              output,
            },
            { type: 'text', text: `Module ${i} looks fine now; the test passes.` },
          ],
        } as Message);
      }
      session.sync();
      expect(session.messages.length).toBeGreaterThanOrEqual(MESSAGES);
      mgr.close();

      // 3. Resume it, run one more turn, measure.
      const s = startSamcode({ cwd: project, env: env(['Still here.']), args: ['-m', 'mock/m', '-c', 'one more'] });
      running.push(s);
      await s.waitFor('Resumed session');
      await s.waitFor('Still here.');
      await sleep(500);
      const mb = rssMb(s.pid());
      process.stdout.write(`NFR-2: ${mb.toFixed(1)} MB RSS with a ${MESSAGES}-message session\n`);
      expect(mb).toBeLessThanOrEqual(LIMIT_MB);
    },
    90_000,
  );
});
