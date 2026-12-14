import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { markSetupDone, setupSteps } from '../src/setup-state.js';

const unknown = { state: 'unknown' } as const;
const trusted = { state: 'trusted', folder: '/p', decidedAt: '2026-12-14' } as const;

describe('when the wizard or the trust prompt shows', () => {
  it('first run: every step; trust only while undecided', () => {
    const root = mkdtempSync(join(tmpdir(), 'samcode-setup-'));
    const o = { userConfigFile: join(root, 'config.jsonc'), stateDir: join(root, 'state'), hasPrompt: false };
    expect(setupSteps({ ...o, trust: unknown })).toHaveLength(7);
    expect(setupSteps({ ...o, trust: trusted })).not.toContain('trust');
    // A prompt on the command line starts work: only the trust prompt.
    expect(setupSteps({ ...o, trust: unknown, hasPrompt: true })).toEqual(['trust']);
    markSetupDone(o.stateDir, { skipped: true, done: [] });
    expect(setupSteps({ ...o, trust: unknown })).toEqual(['trust']);
    expect(setupSteps({ ...o, trust: trusted })).toBeUndefined();
  });

  it('an existing user config means not a first run', () => {
    const root = mkdtempSync(join(tmpdir(), 'samcode-setup-'));
    const userConfigFile = join(root, 'config.jsonc');
    writeFileSync(userConfigFile, '{}');
    expect(setupSteps({ userConfigFile, stateDir: join(root, 's'), hasPrompt: false, trust: trusted })).toBeUndefined();
  });
});
