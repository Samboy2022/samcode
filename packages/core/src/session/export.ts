/**
 * Session export ([S13] §4, [S04] S9.1 AC3, [S16] T4, FR-15.3):
 * - Markdown: title, metadata table, messages with tool calls as collapsible `<details>` blocks,
 *   diffs in ```diff fences, and all secrets redacted.
 * - JSON: versioned record format (`{ v: 1, records }`), with all secrets redacted.
 */
import type { Message, SessionDetail, ToolCallPart } from '../api/types.js';
import { redact, redactString } from '../util/redact.js';
import { RECORD_VERSION, type SessionRecord } from './records.js';

function formatToolCallMd(part: ToolCallPart): string {
  const input = redactString(JSON.stringify(part.input ?? {}, null, 2));
  const lines: string[] = [
    `<details>`,
    `<summary>Tool: <code>${part.tool}</code> (${part.state})</summary>`,
    '',
    '**Input:**',
    '```json',
    input,
    '```',
  ];
  if (part.meta?.diff) {
    lines.push('', '**Diff:**', '```diff', redactString(part.meta.diff), '```');
  }
  if (part.output) {
    lines.push('', '**Output:**', '```', redactString(part.output), '```');
  }
  if (part.error) {
    lines.push('', '**Error:**', '```', redactString(part.error), '```');
  }
  lines.push('', '</details>');
  return lines.join('\n');
}

function formatMessageMd(m: Message): string {
  const heading =
    m.role === 'user'
      ? '## User'
      : m.role === 'assistant'
        ? `## Assistant${m.model ? ` (${m.model})` : ''}`
        : '## Note';
  const blocks: string[] = [heading, ''];
  for (const p of m.parts) {
    switch (p.type) {
      case 'text':
        blocks.push(redactString(p.text), '');
        break;
      case 'reasoning':
        if (!p.redacted && p.text) {
          blocks.push('<details>', '<summary>Reasoning</summary>', '', redactString(p.text), '', '</details>', '');
        }
        break;
      case 'tool_call':
        blocks.push(formatToolCallMd(p), '');
        break;
      case 'compaction':
        blocks.push(
          '<details>',
          '<summary>Compaction summary</summary>',
          '',
          redactString(p.summary),
          '',
          '</details>',
          '',
        );
        break;
      case 'file':
        blocks.push(`Attached file: \`${p.path}\``, '');
        break;
      case 'image':
        blocks.push(`Attached image (${p.mime})`, '');
        break;
      default:
        break;
    }
  }
  return blocks.join('\n').trimEnd();
}

/** Export a session as redacted Markdown ([S13] §4). */
export function exportSessionMarkdown(detail: SessionDetail): string {
  const title = redactString(detail.title || detail.id);
  const lines: string[] = [
    `# ${title}`,
    '',
    '| Field | Value |',
    '|---|---|',
    `| Session | \`${detail.id}\` |`,
    `| Project | \`${detail.cwd}\` |`,
    `| Created | ${detail.createdAt} |`,
    `| Updated | ${detail.updatedAt} |`,
    `| Agent | ${detail.agent} |`,
    `| Model | \`${detail.model}\` |`,
    `| Cost | $${detail.cost.costUsd.toFixed(4)} (${detail.cost.input} in / ${detail.cost.output} out) |`,
    '',
    '---',
    '',
  ];
  for (const m of detail.messages) {
    lines.push(formatMessageMd(m), '');
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

/** Export a session's records as redacted, versioned JSON ([S13] §4, FR-15.3). */
export function exportSessionJson(records: readonly SessionRecord[]): string {
  return `${JSON.stringify({ v: RECORD_VERSION, records: redact(records) }, null, 2)}\n`;
}
