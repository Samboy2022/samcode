import { describe, expect, expectTypeOf, it } from 'vitest';
import type { z } from 'zod';
import {
  MessageSchema,
  ModelRefSchema,
  PartSchema,
  PermissionAnswerSchema,
  type SessionDetailSchema,
  type SessionInfoSchema,
  ToolCallStateSchema,
  type TurnStateSchema,
  type UsageSchema,
  type UserInputSchema,
} from '../../src/api/schemas.js';
import type {
  Message,
  ModelRef,
  Part,
  PermissionAnswer,
  SessionDetail,
  SessionInfo,
  ToolCallState,
  TurnState,
  Usage,
  UserInput,
} from '../../src/api/types.js';

const usage: Usage = { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, reasoning: 0, costUsd: 0.001 };

const message: Message = {
  id: 'msg_1',
  sessionId: 'ses_1',
  role: 'assistant',
  createdAt: '2026-12-14T10:00:00Z',
  agent: 'build',
  model: 'anthropic/claude-sonnet-5-5',
  parts: [
    { type: 'step_start' },
    { type: 'reasoning', text: 'thinking', redacted: false },
    { type: 'text', text: 'Hello' },
    { type: 'file', path: 'src/a.ts', mime: 'text/plain', range: [1, 20] },
    {
      type: 'tool_call',
      callId: 'call_1',
      tool: 'edit',
      input: { path: 'a.ts' },
      state: 'completed',
      output: 'ok',
      meta: { diff: '+a', exitCode: 0 },
    },
    { type: 'compaction', summary: 'earlier work', replacedMessageIds: ['msg_0'] },
    { type: 'step_finish', usage },
  ],
  usage,
  finish: 'stop',
};

describe('schemas match the TypeScript types ([S05] §5)', () => {
  it('z.infer equals the hand-written type', () => {
    expectTypeOf<z.infer<typeof ModelRefSchema>>().toEqualTypeOf<ModelRef>();
    expectTypeOf<z.infer<typeof UsageSchema>>().toEqualTypeOf<Usage>();
    expectTypeOf<z.infer<typeof ToolCallStateSchema>>().toEqualTypeOf<ToolCallState>();
    expectTypeOf<z.infer<typeof TurnStateSchema>>().toEqualTypeOf<TurnState>();
    expectTypeOf<z.infer<typeof PartSchema>>().toEqualTypeOf<Part>();
    expectTypeOf<z.infer<typeof MessageSchema>>().toEqualTypeOf<Message>();
    expectTypeOf<z.infer<typeof SessionInfoSchema>>().toEqualTypeOf<SessionInfo>();
    expectTypeOf<z.infer<typeof SessionDetailSchema>>().toEqualTypeOf<SessionDetail>();
    expectTypeOf<z.infer<typeof UserInputSchema>>().toEqualTypeOf<UserInput>();
    expectTypeOf<z.infer<typeof PermissionAnswerSchema>>().toEqualTypeOf<PermissionAnswer>();
  });
});

describe('schemas validate', () => {
  it('a message with every part type round-trips', () => {
    expect(MessageSchema.parse(message)).toEqual(message);
  });

  it('model refs need provider/model-id', () => {
    expect(ModelRefSchema.safeParse('openrouter/deepseek/deepseek-chat').success).toBe(true);
    expect(ModelRefSchema.safeParse('claude-sonnet').success).toBe(false);
    expect(ModelRefSchema.safeParse('/model').success).toBe(false);
    expect(ModelRefSchema.safeParse('anthropic/').success).toBe(false);
  });

  it('rejects unknown states and part types', () => {
    expect(ToolCallStateSchema.safeParse('finished').success).toBe(false);
    expect(PartSchema.safeParse({ type: 'video', url: 'x' }).success).toBe(false);
    expect(MessageSchema.safeParse({ ...message, role: 'tool' }).success).toBe(false);
  });

  it('permission answers cover the five dialog answers', () => {
    const answers: PermissionAnswer[] = [
      { answer: 'once' },
      { answer: 'session', pattern: 'npm test*' },
      { answer: 'project', pattern: 'npm test*' },
      { answer: 'deny' },
      { answer: 'deny', feedback: 'Use pnpm instead.' },
    ];
    for (const a of answers) expect(PermissionAnswerSchema.parse(a)).toEqual(a);
    expect(PermissionAnswerSchema.safeParse({ answer: 'always' }).success).toBe(false);
  });
});
