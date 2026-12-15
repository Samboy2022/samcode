/**
 * Zod schemas for the core data model (`./types.ts`). Used to validate anything that crosses a
 * process boundary: session files (Task 2.7), the HTTP server (Phase 7), the SDK.
 * `test/api/schemas.test.ts` checks that each `z.infer<…>` equals its TypeScript type.
 */
import { z } from 'zod';

export const ModelRefSchema = z.templateLiteral([z.string().min(1), '/', z.string().min(1)]);

export const UsageSchema = z.object({
  input: z.number(),
  output: z.number(),
  cacheRead: z.number(),
  cacheWrite: z.number(),
  reasoning: z.number(),
  costUsd: z.number(),
});

export const CostTotalsSchema = UsageSchema;

export const ToolCallStateSchema = z.enum([
  'requested',
  'asking',
  'allowed',
  'denied',
  'running',
  'completed',
  'failed',
  'cancelled',
]);

export const FinishReasonSchema = z.enum([
  'stop',
  'length',
  'content-filter',
  'tool-calls',
  'error',
  'interrupted',
  'other',
]);

export const TurnStateSchema = z.enum([
  'idle',
  'streaming',
  'tool_pending_permission',
  'tool_running',
  'done',
  'interrupted',
  'error',
  'budget_exceeded',
]);

export const McpServerStateSchema = z.enum(['disabled', 'connecting', 'connected', 'needs_auth', 'failed']);

export const TextPartSchema = z.object({
  type: z.literal('text'),
  text: z.string(),
  mention: z.literal(true).optional(),
});
export const ReasoningPartSchema = z.object({
  type: z.literal('reasoning'),
  text: z.string(),
  redacted: z.boolean().optional(),
  providerMeta: z.unknown().optional(),
});
export const FilePartSchema = z.object({
  type: z.literal('file'),
  path: z.string(),
  mime: z.string(),
  range: z.tuple([z.number().int(), z.number().int()]).optional(),
});
export const ImagePartSchema = z.object({ type: z.literal('image'), data: z.string(), mime: z.string() });
export const ToolCallPartSchema = z.object({
  type: z.literal('tool_call'),
  callId: z.string(),
  tool: z.string(),
  input: z.unknown(),
  state: ToolCallStateSchema,
  output: z.string().optional(),
  error: z.string().optional(),
  meta: z
    .object({
      diff: z.string().optional(),
      exitCode: z.number().int().optional(),
      truncatedPath: z.string().optional(),
    })
    .optional(),
  /** Images a tool returned (e.g. `read` of a .png), sent to vision models. */
  attachments: z.array(ImagePartSchema).optional(),
  startedAt: z.string().optional(),
  endedAt: z.string().optional(),
  checkpointId: z.string().optional(),
});
export const CompactionPartSchema = z.object({
  type: z.literal('compaction'),
  summary: z.string(),
  replacedMessageIds: z.array(z.string()),
});
export const StepPartSchema = z.object({
  type: z.enum(['step_start', 'step_finish']),
  usage: UsageSchema.optional(),
});

export const PartSchema = z.union([
  TextPartSchema,
  ReasoningPartSchema,
  FilePartSchema,
  ImagePartSchema,
  ToolCallPartSchema,
  CompactionPartSchema,
  StepPartSchema,
]);

export const MessageSchema = z.object({
  id: z.string(),
  sessionId: z.string(),
  role: z.enum(['user', 'assistant', 'system_note']),
  createdAt: z.string(),
  agent: z.string(),
  model: ModelRefSchema.optional(),
  parts: z.array(PartSchema),
  usage: UsageSchema.optional(),
  finish: FinishReasonSchema.optional(),
});

export const SessionInfoSchema = z.object({
  id: z.string(),
  title: z.string(),
  cwd: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  agent: z.string(),
  model: ModelRefSchema,
  status: z.enum(['active', 'idle', 'archived']),
  cost: CostTotalsSchema,
  parentId: z.string().optional(),
});

export const SessionDetailSchema = SessionInfoSchema.extend({
  messages: z.array(MessageSchema),
  turnState: TurnStateSchema,
});

export const UserInputSchema = z.object({
  parts: z.array(z.union([TextPartSchema, FilePartSchema, ImagePartSchema])),
  agent: z.string().optional(),
  model: ModelRefSchema.optional(),
  queue: z.boolean().optional(),
  reasoning: z.enum(['off', 'low', 'medium', 'high']).optional(),
});

export const TurnHandleSchema = z.object({ sessionId: z.string(), turnId: z.string() });

export const PermissionAnswerSchema = z.object({
  answer: z.enum(['once', 'session', 'project', 'deny']),
  pattern: z.string().optional(),
  feedback: z.string().optional(),
});

export const TodoItemSchema = z.object({
  id: z.string(),
  content: z.string(),
  status: z.enum(['pending', 'in_progress', 'completed']),
});

export const McpServerStatusSchema = z.object({
  name: z.string(),
  state: McpServerStateSchema,
  error: z.string().optional(),
});

export const ConfigScopeSchema = z.enum(['user', 'project', 'local']);
