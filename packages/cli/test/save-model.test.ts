import type { ModelRef } from '@samcode-code/core';
import { describe, expect, it } from 'vitest';
import { saveModel } from '../src/model-prefs.js';

const ref = 'openrouter/nvidia/nemotron-3.5-lightning:free' as ModelRef;

function client() {
  const saved: object[] = [];
  return { saved, updateConfig: async (_s: 'user', patch: object) => void saved.push(patch) };
}

describe('saveModel', () => {
  it('saves the picked model in the user config', async () => {
    const c = client();
    await saveModel(c, {}, ref);
    expect(c.saved).toEqual([{ model: ref }]);
  });

  it('still saves, but warns when SAMCODE_MODEL would override it on the next start', async () => {
    const c = client();
    await expect(saveModel(c, { SAMCODE_MODEL: 'deepseek/deepseek-v4-flash' }, ref)).rejects.toThrow(
      /SAMCODE_MODEL=deepseek\/deepseek-v4-flash .*overrides it/,
    );
    expect(c.saved).toEqual([{ model: ref }]);
  });

  it('no warning when SAMCODE_MODEL already names the picked model', async () => {
    await expect(saveModel(client(), { SAMCODE_MODEL: ref }, ref)).resolves.toBeUndefined();
  });
});
