import { describe, expect, it } from 'vitest';
import { providerItems, TELEMETRY_EVENTS } from '../../src/screens/Wizard.js';

describe('wizard provider list', () => {
  it('free options first (OpenRouter free models, Ollama local), ready providers marked', () => {
    const items = providerItems([
      { id: 'anthropic', name: 'Anthropic', configured: true, loginable: true, browser: false },
      { id: 'openai', name: 'OpenAI', configured: false, loginable: true, browser: false },
      { id: 'ollama', name: 'Ollama', configured: false, loginable: false, browser: false, note: 'local' },
      { id: 'openrouter', name: 'OpenRouter', configured: false, loginable: true, browser: true },
    ]);
    expect(items.map((i) => i.id)).toEqual(['ollama', 'openrouter', 'anthropic', 'openai']);
    expect(items[0]).toMatchObject({ group: 'Free to start', tags: ['runs locally'] });
    expect(items[1]).toMatchObject({ group: 'Free to start', tags: ['free models'] });
    expect(items[2]).toMatchObject({ group: 'Ready (key found)', marker: '✓ ready' });
    expect(items[3]).toMatchObject({ group: 'Other providers' });
  });

  it('telemetry lists exactly the [S16] §5 events', () => {
    expect(TELEMETRY_EVENTS.map((e) => e.split(' ')[0])).toEqual([
      'app_started',
      'session_completed',
      'error',
      'feature_used',
    ]);
  });
});
