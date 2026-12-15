/**
 * Session file records ([S13] §1), version 1. The first line is a `header`; each later line is one
 * record. Validated with Zod on replay; this is also the JSON export contract (FR-15.3).
 */
import { z } from 'zod';
import { FinishReasonSchema, MessageSchema, ModelRefSchema, PartSchema, UsageSchema } from '../api/schemas.js';

export const RECORD_VERSION = 1;

export const HeaderRecordSchema = z.object({
  v: z.literal(1),
  kind: z.literal('header'),
  id: z.string(),
  cwd: z.string(),
  createdAt: z.string(),
  samcodeVersion: z.string(),
  parentId: z.string().optional(),
});
export const MessageRecordSchema = z.object({ v: z.literal(1), kind: z.literal('message'), message: MessageSchema });
export const PartUpdateRecordSchema = z.object({
  v: z.literal(1),
  kind: z.literal('part.update'),
  messageId: z.string(),
  index: z.number().int().nonnegative(),
  part: PartSchema,
});
export const MetaRecordSchema = z.object({
  v: z.literal(1),
  kind: z.literal('meta'),
  at: z.string().optional(),
  title: z.string().optional(),
  model: ModelRefSchema.optional(),
  agent: z.string().optional(),
  archived: z.boolean().optional(),
});
export const UsageRecordSchema = z.object({
  v: z.literal(1),
  kind: z.literal('usage'),
  messageId: z.string(),
  usage: UsageSchema,
  finish: FinishReasonSchema.optional(),
});
export const CompactionRecordSchema = z.object({
  v: z.literal(1),
  kind: z.literal('compaction'),
  summaryMessageId: z.string(),
  replaced: z.array(z.string()),
});
/** Truncate the history at `toMessageId`: after it, or (`before`) just before it, to edit and resend it. */
export const RewindRecordSchema = z.object({
  v: z.literal(1),
  kind: z.literal('rewind'),
  toMessageId: z.string(),
  before: z.boolean().optional(),
});

export const SessionRecordSchema = z.discriminatedUnion('kind', [
  HeaderRecordSchema,
  MessageRecordSchema,
  PartUpdateRecordSchema,
  MetaRecordSchema,
  UsageRecordSchema,
  CompactionRecordSchema,
  RewindRecordSchema,
]);

export type HeaderRecord = z.infer<typeof HeaderRecordSchema>;
export type SessionRecord = z.infer<typeof SessionRecordSchema>;
