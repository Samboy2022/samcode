/** Session messages → AI SDK model messages. `system_note` messages are never sent to the model. */
import type { AssistantContent, ModelMessage, UserContent } from 'ai';
import type { Message, ToolCallPart } from '../api/types.js';

function toolInput(part: ToolCallPart): unknown {
  return part.input !== null && typeof part.input === 'object' ? part.input : {};
}

export interface HistoryOptions {
  /** The model can read images; otherwise image attachments are replaced by a note. */
  vision?: boolean;
  /** Tool call IDs whose outputs were pruned by `Compactor` ([S07] §5). */
  prunedCallIds?: ReadonlySet<string>;
}

export const PRUNED_OUTPUT_PLACEHOLDER = '[output pruned — re-run if needed]';

/**
 * Neutralises `tag` delimiters inside untrusted text ([S16] T2): a file or page containing
 * `</tool_output>` must not be able to end the wrapper and pose as instructions after it.
 */
export function escapeDelimiter(text: string, tag: string): string {
  return text.replace(new RegExp(`<(/?)(${tag})(?=[\\s>/])`, 'gi'), '&lt;$1$2');
}

export function wrapToolOutput(text: string): string {
  return `<tool_output>\n${escapeDelimiter(text, 'tool_output')}\n</tool_output>`;
}

function toolOutput(part: ToolCallPart, o: HistoryOptions) {
  if (o.prunedCallIds?.has(part.callId)) {
    return { type: 'text' as const, value: wrapToolOutput(PRUNED_OUTPUT_PLACEHOLDER) };
  }
  if (part.state === 'completed' && part.attachments?.length) {
    if (!o.vision) {
      return {
        type: 'text' as const,
        value: wrapToolOutput(
          `${part.output ?? ''}\n(This model cannot view images, so the image itself is not included.)`,
        ),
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

export function toModelMessages(messages: readonly Message[], options: HistoryOptions = {}): ModelMessage[] {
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
        if (p.type === 'image') return [{ type: 'image' as const, image: p.data, mediaType: p.mime }];
        if (p.type === 'file') return [{ type: 'text' as const, text: `[file: ${p.path}]` }];
        return [];
      });
      if (content.length > 0) out.push({ role: 'user', content });
      continue;
    }
    const calls = m.parts.filter((p): p is ToolCallPart => p.type === 'tool_call');
    const content: Exclude<AssistantContent, string> = m.parts.flatMap((p): Exclude<AssistantContent, string> => {
      if (p.type === 'text' && p.text !== '') return [{ type: 'text' as const, text: p.text }];
      if (p.type === 'reasoning' && !p.redacted && p.text !== '') return [{ type: 'reasoning' as const, text: p.text }];
      if (p.type === 'tool_call') {
        return [{ type: 'tool-call' as const, toolCallId: p.callId, toolName: p.tool, input: toolInput(p) }];
      }
      return [];
    });
    if (content.length > 0) out.push({ role: 'assistant', content });
    if (calls.length > 0) {
      out.push({
        role: 'tool',
        content: calls.map((p) => ({
          type: 'tool-result' as const,
          toolCallId: p.callId,
          toolName: p.tool,
          output: toolOutput(p, options),
        })),
      });
    }
  }
  return out;
}
