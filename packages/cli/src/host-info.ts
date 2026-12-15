/** What the TUI's `/status`, `/cost`, `/init`, `/memory`, and `#` read from the host ([S11] §4). */
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type AgentRunner,
  appendMemoryToRulesFile,
  type ConfigService,
  type CostTracker,
  exportSessionJson,
  exportSessionMarkdown,
  initAgentsFile,
  type ModelRef,
  type RulesLoader,
  type SessionManager,
} from '@samcode-code/core';
import type { HostInfo } from '@samcode-code/tui';

export function createHostInfo(o: {
  version: string;
  configService: Pick<ConfigService, 'layers'>;
  tracker: Pick<CostTracker, 'totals' | 'byModel'>;
  projectDir?: string;
  rulesLoader?: RulesLoader;
  runner?: AgentRunner;
  sessions?: SessionManager;
  model?: () => ModelRef | undefined;
  env?: Readonly<Record<string, string | undefined>>;
  now?: () => Date;
}): HostInfo {
  const { rulesLoader, projectDir, runner, sessions } = o;
  const rulesPath = projectDir ? join(projectDir, 'AGENTS.md') : undefined;
  return {
    version: o.version,
    configFiles: o.configService.layers().flatMap((l) => l.files),
    costReport: async (sessionId) => {
      const now = (o.now ?? (() => new Date()))();
      const day = now.toISOString().slice(0, 10);
      const month = day.slice(0, 7);
      return {
        // Sessions can span months; the ledger for this month holds today's part of it.
        session: sessionId ? o.tracker.totals({ sessionId, month }) : o.tracker.totals({ sessionId: '', month }),
        today: o.tracker.totals({ day }),
        month: o.tracker.totals({ month }),
        byModel: o.tracker.byModel({ month }),
      };
    },
    ...(rulesLoader
      ? {
          rulesSummary: () => {
            const loaded = rulesLoader.load();
            return {
              files: loaded.files.map((f) => f.path),
              tokens: loaded.tokens,
              truncated: loaded.truncated,
              untrusted: loaded.untrusted,
              ...(loaded.warning ? { warning: loaded.warning } : {}),
            };
          },
        }
      : {}),
    ...(rulesPath
      ? {
          appendMemory: async (text: string) => appendMemoryToRulesFile(rulesPath, text),
          openMemory: async () => {
            if (!existsSync(rulesPath)) writeFileSync(rulesPath, '# Project Instructions\n\n', 'utf8');
            const env = o.env ?? process.env;
            const editor = env.VISUAL || env.EDITOR || (process.platform === 'win32' ? 'notepad' : 'vi');
            const [cmd, ...args] = editor.split(/\s+/).filter(Boolean);
            if (!cmd) throw new Error('No editor configured ($EDITOR or $VISUAL).');
            const res = spawnSync(cmd, [...args, rulesPath], { stdio: 'inherit', env: env as NodeJS.ProcessEnv });
            if (res.error) throw res.error;
            return rulesPath;
          },
        }
      : {}),
    ...(projectDir && runner && sessions
      ? {
          runInit: async (sessionId) => {
            const model = o.model?.();
            if (!model) throw new Error('No model selected. Run /model first.');
            const res = await initAgentsFile({
              cwd: projectDir,
              runner,
              sessions,
              model,
              ...(sessionId ? { parentSessionId: sessionId } : {}),
            });
            return res.path;
          },
        }
      : {}),
    ...(sessions
      ? {
          renameSession: async (sessionId: string, title: string) => {
            sessions.rename(sessionId, title);
          },
          deleteSession: async (sessionId: string) => {
            sessions.delete(sessionId);
          },
          exportToFile: async (sessionId: string, format: 'md' | 'json', outPath?: string) => {
            const content =
              format === 'json'
                ? exportSessionJson(sessions.readRecords(sessionId))
                : exportSessionMarkdown(sessions.load(sessionId).detail());
            const target = outPath ?? join(projectDir ?? process.cwd(), `${sessionId}.${format}`);
            writeFileSync(target, content, 'utf8');
            return target;
          },
        }
      : {}),
  };
}
