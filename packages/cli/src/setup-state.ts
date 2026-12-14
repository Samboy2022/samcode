/**
 * When the TUI starts with the setup wizard ([S04] S6.7) or the folder trust prompt ([S16] §3).
 * First run = no user config file and the wizard never finished or was skipped (`<state>/setup.json`).
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TrustState } from '@samcode-code/core';

export type SetupStep = 'theme' | 'provider' | 'login' | 'model' | 'smallModel' | 'telemetry' | 'trust';
const ALL: readonly SetupStep[] = ['theme', 'provider', 'login', 'model', 'smallModel', 'telemetry', 'trust'];

export function setupMarker(stateDir: string): string {
  return join(stateDir, 'setup.json');
}

export function setupSteps(o: {
  userConfigFile: string;
  stateDir: string;
  trust: TrustState;
  /** `samcode "<prompt>"`: start working, no wizard (trust is still asked). */
  hasPrompt: boolean;
}): SetupStep[] | undefined {
  const firstRun = !existsSync(o.userConfigFile) && !existsSync(setupMarker(o.stateDir)) && !o.hasPrompt;
  const askTrust = o.trust.state === 'unknown';
  if (firstRun) return askTrust ? [...ALL] : ALL.filter((s) => s !== 'trust');
  return askTrust ? ['trust'] : undefined;
}

export function markSetupDone(stateDir: string, r: { skipped: boolean; done: readonly string[] }): void {
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(
    setupMarker(stateDir),
    `${JSON.stringify({ at: new Date().toISOString(), skipped: r.skipped, done: r.done }, null, 2)}\n`,
  );
}
