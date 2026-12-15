/**
 * Undo and rewind ([S13] §5, [S04] S9.2, FR-9.3):
 * - `undoLastTurn`: restores all paths changed during the last turn (in reverse checkpoint order,
 *   deleting created files) and adds a system note so the model knows.
 * - `rewindSession`: supports `files + conversation`, `conversation only`, and `files only`,
 *   writing a `rewind` JSONL record when truncating conversation.
 */
import type { CheckpointStore, RestoreResult } from '../checkpoint/store.js';
import { SamCodeError } from '../util/errors.js';
import { newId } from '../util/id.js';
import type { Session } from './session.js';

export const REWIND_LIMITATIONS =
  'Changes made by external programs or by bash in untracked/ignored paths may not be restorable; databases and network side effects are never undone.';

export interface UndoResult {
  restored: string[];
  deleted: string[];
  checkpointsRestored: number;
}

function collectCheckpointIdsReverse(session: Session, fromIndexExclusive: number): string[] {
  const seen = new Set<string>();
  const ids: string[] = [];
  for (let i = session.messages.length - 1; i > fromIndexExclusive; i--) {
    const m = session.messages[i];
    if (!m) continue;
    for (let j = m.parts.length - 1; j >= 0; j--) {
      const p = m.parts[j];
      if (p?.type === 'tool_call' && p.checkpointId && !seen.has(p.checkpointId)) {
        seen.add(p.checkpointId);
        ids.push(p.checkpointId);
      }
    }
  }
  return ids;
}

async function restoreCheckpoints(
  checkpoints: CheckpointStore | undefined,
  ids: readonly string[],
): Promise<UndoResult> {
  const restored = new Set<string>();
  const deleted = new Set<string>();
  let count = 0;
  if (!checkpoints) return { restored: [], deleted: [], checkpointsRestored: 0 };
  for (const id of ids) {
    if (!checkpoints.get(id)) continue;
    const r: RestoreResult = await checkpoints.restore(id);
    for (const p of r.restored) restored.add(p);
    for (const p of r.deleted) deleted.add(p);
    count++;
  }
  return { restored: [...restored], deleted: [...deleted], checkpointsRestored: count };
}

/** Restore all file changes from the last user turn and inform the model via a system note. */
export async function undoLastTurn(session: Session, checkpoints?: CheckpointStore): Promise<UndoResult> {
  let lastUserIdx = -1;
  for (let i = session.messages.length - 1; i >= 0; i--) {
    if (session.messages[i]?.role === 'user') {
      lastUserIdx = i;
      break;
    }
  }
  if (lastUserIdx === -1) {
    throw new SamCodeError('INTERNAL', 'Nothing to undo in this session.');
  }
  const ckpIds = collectCheckpointIdsReverse(session, lastUserIdx);
  const res = await restoreCheckpoints(checkpoints, ckpIds);
  session.clearReadSnapshots();
  session.note("User undid the last turn's changes.", newId('msg'), session.agent);
  session.sync();
  return res;
}

/** Rewind files and/or conversation to `messageId` ([S13] §5). */
export async function rewindSession(
  session: Session,
  messageId: string,
  opts: { files: boolean; conversation: boolean },
  checkpoints?: CheckpointStore,
): Promise<UndoResult> {
  const idx = session.messages.findIndex((m) => m.id === messageId);
  if (idx === -1) {
    throw new SamCodeError('INTERNAL', `Message ${messageId} was not found in session ${session.id}.`);
  }

  let res: UndoResult = { restored: [], deleted: [], checkpointsRestored: 0 };
  if (opts.files) {
    // Restore everything changed at or after `messageId`
    const ckpIds = collectCheckpointIdsReverse(session, idx - 1);
    res = await restoreCheckpoints(checkpoints, ckpIds);
    session.clearReadSnapshots();
  }

  if (opts.conversation) {
    // Keep messages strictly before `messageId` if rewinding to edit that user message, or up to `messageId`?
    // [S13] §5: "truncate after that message (records kept in log, flagged) and prefill input with that message for editing"
    session.recordRewind(messageId);
  } else if (opts.files) {
    session.note('User rewound files to an earlier checkpoint.', newId('msg'), session.agent);
  }

  session.sync();
  return res;
}
