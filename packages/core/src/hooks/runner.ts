/**
 * `HookRunner` ([S05] §4, [S12] §4, [S04] S11.3, [S16] T3):
 * Runs configured shell hooks on agent lifecycle events:
 * `session_start`, `user_prompt`, `pre_tool`, `post_tool`, `stop`, `notification`, `pre_compact`.
 * - Passes JSON on stdin + `SAMCODE_EVENT`, `SAMCODE_TOOL`, `SAMCODE_FILE_PATHS`, `SAMCODE_SESSION_ID`.
 * - Exit 0 → continue (+ optional `{ context }` JSON from stdout).
 * - Exit 2 → block with stderr shown to the model (`pre_tool`) or user (`user_prompt`).
 * - Other non-zero / timeout → warning, continue.
 * - Project-defined hooks NEVER run in untrusted folders.
 */
import { spawn } from 'node:child_process';
import type { HOOK_EVENTS } from '../config/schema.js';
import { commandEnv, resolveShell } from '../tool/bash/shell.js';

export type HookEventName = (typeof HOOK_EVENTS)[number];

export const DEFAULT_HOOK_TIMEOUT_MS = 60_000;

export interface HookEntry {
  command: string;
  match?: string;
  timeoutMs?: number;
  blocking?: boolean;
  /** True when defined by a project config file (never runs in untrusted folders). */
  fromProject?: boolean;
}

export interface HookPayload {
  event: HookEventName;
  sessionId: string;
  cwd: string;
  tool?: string;
  input?: unknown;
  output?: string;
  prompt?: string;
  filePaths?: readonly string[];
}

export interface HookRunResult {
  blocked: boolean;
  reason?: string;
  addedContext: string[];
  warnings: string[];
  executed: number;
}

export interface HookRunnerOptions {
  hooks: Partial<Record<HookEventName, readonly HookEntry[]>>;
  trusted: boolean;
  onWarning?: (message: string) => void;
}

function matchesHook(hook: HookEntry, payload: HookPayload): boolean {
  if (!hook.match) return true;
  const target = payload.tool ?? payload.prompt ?? '';
  try {
    return new RegExp(hook.match).test(target);
  } catch {
    return false;
  }
}

function runShellHook(
  hook: HookEntry,
  payload: HookPayload,
  signal?: AbortSignal,
): Promise<{ code: number | null; stdout: string; stderr: string; timedOut: boolean }> {
  return new Promise((resolve) => {
    const shell = resolveShell();
    const env: Record<string, string> = {
      ...commandEnv(),
      SAMCODE_EVENT: payload.event,
      SAMCODE_SESSION_ID: payload.sessionId,
      ...(payload.tool ? { SAMCODE_TOOL: payload.tool } : {}),
      ...(payload.filePaths?.length ? { SAMCODE_FILE_PATHS: payload.filePaths.join(' ') } : {}),
    };

    // PowerShell `-Command` collapses non-zero native exit codes to 0/1 unless `$LASTEXITCODE` is
    // forwarded explicitly — required on Windows so exit 2 blocks a tool call ([S12] §4).
    const cmd =
      shell.kind === 'pwsh' ? `${hook.command}\nif ($null -ne $LASTEXITCODE) { exit $LASTEXITCODE }` : hook.command;
    const proc = spawn(shell.file, shell.args(cmd), {
      cwd: payload.cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      ...(shell.verbatim ? { windowsVerbatimArguments: true } : {}),
    });

    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;

    const finish = (code: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    };

    const timeoutMs = hook.timeoutMs ?? DEFAULT_HOOK_TIMEOUT_MS;
    const timer = setTimeout(() => {
      timedOut = true;
      proc.kill('SIGKILL');
      finish(null);
    }, timeoutMs);

    if (signal) {
      signal.addEventListener(
        'abort',
        () => {
          proc.kill('SIGKILL');
          finish(null);
        },
        { once: true },
      );
    }

    proc.stdout.on('data', (c: Buffer) => {
      stdout += c.toString('utf8');
    });
    proc.stderr.on('data', (c: Buffer) => {
      stderr += c.toString('utf8');
    });
    proc.on('error', (err) => {
      stderr += err.message;
      finish(1);
    });
    proc.on('close', (code) => finish(code));

    try {
      proc.stdin.end(`${JSON.stringify(payload)}\n`);
    } catch {
      // Child may exit before reading stdin
    }
  });
}

export class HookRunner {
  readonly #o: HookRunnerOptions;

  constructor(options: HookRunnerOptions) {
    this.#o = options;
  }

  async run(event: HookEventName, payload: Omit<HookPayload, 'event'>, signal?: AbortSignal): Promise<HookRunResult> {
    const list = this.#o.hooks[event] ?? [];
    const fullPayload: HookPayload = { event, ...payload };
    const addedContext: string[] = [];
    const warnings: string[] = [];
    let executed = 0;

    for (const hook of list) {
      if (hook.fromProject && !this.#o.trusted) continue;
      if (!matchesHook(hook, fullPayload)) continue;
      executed++;

      const res = await runShellHook(hook, fullPayload, signal);
      if (res.timedOut) {
        const w = `Hook "${hook.command}" timed out after ${hook.timeoutMs ?? DEFAULT_HOOK_TIMEOUT_MS} ms.`;
        warnings.push(w);
        this.#o.onWarning?.(w);
        continue;
      }
      if (res.code === 2) {
        return {
          blocked: true,
          reason: res.stderr.trim() || `Blocked by ${event} hook.`,
          addedContext,
          warnings,
          executed,
        };
      }
      if (res.code !== 0) {
        const w = `Hook "${hook.command}" exited with code ${res.code ?? 'unknown'}${res.stderr.trim() ? `: ${res.stderr.trim()}` : ''}.`;
        warnings.push(w);
        this.#o.onWarning?.(w);
        continue;
      }
      // Exit 0: optional JSON `{ context: "..." }` on stdout
      const trimmed = res.stdout.trim();
      if (trimmed.startsWith('{')) {
        try {
          const parsed = JSON.parse(trimmed) as { context?: unknown };
          if (typeof parsed.context === 'string' && parsed.context.trim()) {
            addedContext.push(parsed.context.trim());
          }
        } catch {
          // Non-JSON stdout on exit 0 is fine
        }
      }
    }

    return { blocked: false, addedContext, warnings, executed };
  }
}
