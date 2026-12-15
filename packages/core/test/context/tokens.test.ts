import { describe, expect, it } from 'vitest';
import {
  contextUsageRatio,
  effectiveContextWindow,
  estimateMessagesTokens,
  estimateOpenAiTokens,
  estimateTextTokens,
  type Message,
  TokenEstimator,
} from '../../src/index.js';

describe('Task 5.4 — Token estimation and context meter (S8.5)', () => {
  it('uses OpenAI-family pre-tokenizer for gpt and chars/3.6 otherwise', () => {
    const sample = 'function greet(name: string) { return "Hello, " + name + "!"; }';
    const gptCount = estimateTextTokens(sample, 'gpt');
    const claudeCount = estimateTextTokens(sample, 'claude');
    expect(gptCount).toBe(estimateOpenAiTokens(sample));
    expect(gptCount).toBeGreaterThan(10);
    expect(claudeCount).toBe(Math.ceil(sample.length / 3.6));
  });

  it('AC1: per-model correction factor brings estimates within ±10% of provider-reported usage', () => {
    const estimator = new TokenEstimator();
    const ref = 'anthropic/claude-sonnet-5-5' as const;
    const msgs: Message[] = [
      {
        id: 'msg_1',
        sessionId: 'ses_1',
        role: 'user',
        createdAt: '2026-12-15T10:00:00Z',
        agent: 'build',
        parts: [{ type: 'text', text: 'Explain the architecture of this TypeScript monorepo. '.repeat(20) }],
      },
    ];

    const first = estimator.estimatePrompt(ref, { systemText: 'You are SamCode.', messages: msgs, family: 'claude' });
    // Suppose the provider actually tokenises this text 1.35x denser than the raw heuristic.
    const actual1 = Math.round(first.raw * 1.35);
    estimator.calibrate(ref, first.raw, actual1);

    const second = estimator.estimatePrompt(ref, { systemText: 'You are SamCode.', messages: msgs, family: 'claude' });
    const err = Math.abs(second.calibrated - actual1) / actual1;
    expect(err).toBeLessThan(0.1);

    // Independent per model
    expect(estimator.factor('openai/gpt-5')).toBe(1);
  });

  it('AC2: computes context % against (window - maxOutput) and ignores system_note', () => {
    expect(effectiveContextWindow({ context: 200_000, maxOutput: 8_192 })).toBe(191_808);
    const ratio = contextUsageRatio(95_904, { context: 200_000, maxOutput: 8_192 });
    expect(ratio).toBeCloseTo(0.5, 4);

    const msgs: Message[] = [
      {
        id: 'm1',
        sessionId: 's1',
        role: 'system_note',
        createdAt: '2026-12-15T10:00:00Z',
        agent: 'build',
        parts: [{ type: 'text', text: 'x'.repeat(5000) }],
      },
    ];
    expect(estimateMessagesTokens(msgs, 'claude')).toBe(0);
  });
});
