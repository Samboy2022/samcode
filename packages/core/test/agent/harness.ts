/** Shared setup for loop tests: temp project, bus recorder, session, mock model, runner. */

import { vi } from 'vitest';
import { AgentRunner, type AgentRunnerOptions } from '../../src/agent/runner.js';
import type { ModelRef } from '../../src/api/types.js';
import { EventBus } from '../../src/bus/bus.js';
import type { SamCodeEvent } from '../../src/bus/events.js';
import type { CheckpointStore } from '../../src/checkpoint/store.js';
import { StubPermissionEngine } from '../../src/permission/engine.js';
import { SessionManager } from '../../src/session/manager.js';
import { tempProject } from '../fixtures.js';
import { MockLanguageModel, type MockScriptEntry } from '../mock-model.js';

export function harness(
  script: MockScriptEntry[] | Record<string, MockScriptEntry[]>,
  options: Partial<AgentRunnerOptions> & {
    model?: ModelRef;
    files?: Record<string, string>;
    /** Builds the runner's CheckpointStore once the project folder exists. */
    withCheckpoints?: (projectDir: string) => CheckpointStore;
  } = {},
) {
  const project = tempProject(options.files ?? { 'a.txt': 'alpha\n', 'b.txt': 'beta\n' });
  const bus = new EventBus();
  const events: SamCodeEvent[] = [];
  bus.subscribe({}, (e) => events.push(e));
  const manager = new SessionManager({ dir: project.path('.sessions'), cwd: project.dir, samcodeVersion: 'test', bus });
  const ref = options.model ?? 'mock/model';
  const session = manager.create({ agent: 'build', model: ref });
  const mocks: Record<string, MockLanguageModel> = {};
  const scripts = Array.isArray(script) ? { [ref]: script } : script;
  for (const [r, s] of Object.entries(scripts)) mocks[r] = new MockLanguageModel(s, { modelId: r });
  const getModel = vi.fn(async (r: ModelRef) => {
    const m = mocks[r];
    if (!m) throw new Error(`no mock for ${r}`);
    return m;
  });
  const sleeps: number[] = [];
  const { withCheckpoints, ...runnerOptions } = options;
  const checkpoints = withCheckpoints?.(project.dir);
  const runner = new AgentRunner({
    models: { getModel },
    permissions: new StubPermissionEngine('allow'),
    cwd: project.dir,
    bus,
    retry: { sleep: async (ms) => void sleeps.push(ms), random: () => 0 },
    truncateDir: project.path('.tmp'),
    ...(checkpoints ? { checkpoints } : {}),
    ...runnerOptions,
  });
  const run = (text: string, signal = new AbortController().signal) =>
    runner.runTurn(session, { parts: [{ type: 'text', text }] }, signal);
  const types = () => events.map((e) => e.type).filter((t) => t !== 'session.updated');
  return {
    checkpoints,
    project,
    bus,
    events,
    manager,
    session,
    mocks,
    mock: mocks[ref] as MockLanguageModel,
    getModel,
    runner,
    run,
    sleeps,
    types,
  };
}
