import { describe, expect, it } from 'vitest';
import { InProcessCoreClient } from '../../src/api/core-api.js';
import { SamCodeError } from '../../src/util/errors.js';
import { harness } from '../agent/harness.js';
import { text } from '../mock-model.js';

describe('CoreAPI.setModel (basic, Task 4.2)', () => {
  it('records the model on the session and emits session.updated', async () => {
    const h = harness([text('hi')]);
    const client = new InProcessCoreClient({ bus: h.bus, sessions: h.manager, runner: h.runner });
    await client.setModel(h.session.id, 'openai/gpt-5.2');
    expect(h.session.info().model).toBe('openai/gpt-5.2');
    expect(h.events.map((e) => e.type)).toContain('session.updated');
  });

  it('refuses something that is not provider/model', async () => {
    const h = harness([text('hi')]);
    const client = new InProcessCoreClient({ bus: h.bus, sessions: h.manager, runner: h.runner });
    const err = await client.setModel(h.session.id, 'gpt' as never).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SamCodeError);
    expect((err as SamCodeError).code).toBe('PROVIDER_UNKNOWN');
  });
});
