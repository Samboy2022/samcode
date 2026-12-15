/**
 * Cross-provider message conversion ([S09] §5, [S04] S2.5, FR-5.6):
 * Converts provider-neutral session messages into AI SDK `ModelMessage[]` for a target model:
 * - Keeps `reasoning` parts only when the message's provider matches the target provider (dropping
 *   provider-specific thinking blocks/signatures across providers).
 * - Replaces images with `[image omitted: model has no vision]` when the target model lacks vision.
 * - Normalises tool-call IDs consistently between `tool-call` and `tool-result` to satisfy each
 *   provider's charset and length constraints.
 * - Respects `prunedCallIds` from `Compactor` and wraps tool outputs in `<tool_output>` delimiters.
 */
import { createHash } from 'node:crypto';
import type { AssistantContent, ModelMessage, UserContent } from 'ai';
import { PRUNED_OUTPUT_PLACEHOLDER, wrapToolOutput } from '../agent/history.js';
import type { Message, ModelInfo, ModelRef, ToolCallPart } from '../api/types.js';
import { parseModelRef } from './model-ref.js';

export const IMAGE_OMITTED_NOTE = '[image omitted: model has no vision]';

export interface ConvertOptions {
  targetRef: ModelRef;
  targetInfo?: Pick<ModelInfo, 'provider' | 'capabilities' | 'family'>;
  prunedCallIds?: ReadonlySet<string>;
}

/** Normalise a tool call ID to satisfy the target provider's charset & length rules. */
export function normalizeToolCallId(id: string, provider: string): string {
  if (provider === 'mistral') {
    const alnum = id.replace(/[^A-Za-z0-9]/g, '');
    if (alnum.length === 9) return alnum;
    return createHash('sha256').update(id).digest('hex').slice(0, 9);
  }
  const maxLen = provider === 'openai' ? 40 : 64;
  const cleaned = id.replace(/[^A-Za-z0-9_-]/g, '_');
  if (cleaned.length > 0 && cleaned.length <= maxLen) return cleaned;
  const hash = createHash('sha256').update(id).digest('hex').slice(0, 12);
  const prefix = cleaned.slice(0, Math.max(0, maxLen - hash.length - 1));
  return prefix ? `${prefix}_${hash}` : `call_${hash}`;
}

function toolInput(part: ToolCallPart): unknown {
  return part.input !== null && typeof part.input === 'object' ? part.input : {};
}

function convertToolOutput(part: ToolCallPart, vision: boolean, prunedCallIds?: ReadonlySet<string>) {
  if (prunedCallIds?.has(part.callId)) {
    return { type: 'text' as const, value: wrapToolOutput(PRUNED_OUTPUT_PLACEHOLDER) };
  }
  if (part.state === 'completed' && part.attachments?.length) {
    if (!vision) {
      return {
        type: 'text' as const,
        value: wrapToolOutput(`${part.output ?? ''}\n${IMAGE_OMITTED_NOTE}`.trim()),
      };
    }
    return {
      type: 'content' as const,
      value: [
        { type: 'text' as const, text: wrapToolOutput(part.output ?? '') },
        ...part.attachments.map((a) => ({ type: 'file-data' as const, data: a.data, mediaType: a.mime })),
      ],
    };
  }
  if (part.state === 'completed') return { type: 'text' as const, value: wrapToolOutput(part.output ?? '') };
  if (part.state === 'denied')
    return { type: 'error-text' as const, value: wrapToolOutput(part.output ?? part.error ?? 'Denied.') };
  if (part.state === 'cancelled')
    return { type: 'error-text' as const, value: wrapToolOutput('Cancelled by the user.') };
  return { type: 'error-text' as const, value: wrapToolOutput(part.output ?? part.error ?? 'Tool failed.') };
}

/**
 * Convert session messages into AI SDK `ModelMessage[]` tailored for `options.targetRef`.
 */
export function convertToModelMessages(messages: readonly Message[], options: ConvertOptions): ModelMessage[] {
  const targetProvider = options.targetInfo?.provider ?? parseModelRef(options.targetRef)?.provider ?? '';
  const vision = options.targetInfo?.capabilities.vision ?? false;
  const idMap = new Map<string, string>();
  const mapId = (raw: string): string => {
    let mapped = idMap.get(raw);
    if (mapped === undefined) {
      mapped = normalizeToolCallId(raw, targetProvider);
      idMap.set(raw, mapped);
    }
    return mapped;
  };

  const out: ModelMessage[] = [];
  for (const m of messages) {
    const compaction = m.parts.find((p) => p.type === 'compaction');
    if (compaction && compaction.type === 'compaction') {
      out.push({
        role: 'user',
        content: [{ type: 'text', text: `[Conversation summary]\n${compaction.summary}` }],
      });
      continue;
    }
    if (m.role === 'system_note') continue;

    if (m.role === 'user') {
      const content: Exclude<UserContent, string> = m.parts.flatMap((p): Exclude<UserContent, string> => {
        if (p.type === 'text') return [{ type: 'text' as const, text: p.text }];
        if (p.type === 'image') {
          if (!vision) return [{ type: 'text' as const, text: IMAGE_OMITTED_NOTE }];
          return [{ type: 'image' as const, image: p.data, mediaType: p.mime }];
        }
        if (p.type === 'file') return [{ type: 'text' as const, text: `[file: ${p.path}]` }];
        return [];
      });
      if (content.length > 0) out.push({ role: 'user', content });
      continue;
    }

    // Assistant message: keep reasoning only for same-provider continuations ([S09] §5).
    const msgProvider = m.model ? parseModelRef(m.model)?.provider : undefined;
    const keepReasoning = msgProvider !== undefined && msgProvider === targetProvider;

    const calls = m.parts.filter((p): p is ToolCallPart => p.type === 'tool_call');
    const content: Exclude<AssistantContent, string> = m.parts.flatMap((p): Exclude<AssistantContent, string> => {
      if (p.type === 'text' && p.text !== '') return [{ type: 'text' as const, text: p.text }];
      if (p.type === 'reasoning' && keepReasoning && !p.redacted && p.text !== '') {
        return [
          {
            type: 'reasoning' as const,
            text: p.text,
            ...(p.providerMeta && typeof p.providerMeta === 'object'
              ? { providerOptions: p.providerMeta as Record<string, never> }
              : {}),
          },
        ];
      }
      if (p.type === 'tool_call') {
        return [{ type: 'tool-call' as const, toolCallId: mapId(p.callId), toolName: p.tool, input: toolInput(p) }];
      }
      return [];
    });

    if (content.length > 0) out.push({ role: 'assistant', content });
    if (calls.length > 0) {
      out.push({
        role: 'tool',
        content: calls.map((p) => ({
          type: 'tool-result' as const,
          toolCallId: mapId(p.callId),
          toolName: p.tool,
          output: convertToolOutput(p, vision, options.prunedCallIds),
        })),
      });
    }
  }
  return out;
}
