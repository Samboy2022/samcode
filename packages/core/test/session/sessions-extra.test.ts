import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  exportSessionJson,
  exportSessionMarkdown,
  fallbackTitle,
  generateSessionTitle,
  InProcessCoreClient,
  normalizeTitle,
  REDACTED,
  SessionManager,
} from '../../src/index.js';
import { MockLanguageModel, rateLimited, text } from '../mock-model.js';

const dirs: string[] = [];
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'samcode-ses57-'));
  dirs.push(d);
  return d;
}

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('Task 5.7 — Resume, continue, rename, export, and auto titles (S9.1)', () => {
  it('AC1: hides child sessions from list()/latest(), supports rename/delete, resets stale-read snapshots on resume', () => {
    const dir = tempDir();
    const mgr = new SessionManager({ dir, cwd: dir, samcodeVersion: '0.1.0' });
    const parent = mgr.create({ agent: 'build', model: 'anthropic/claude-sonnet-5-5' });
    const child = mgr.create({ agent: 'explore', model: 'anthropic/claude-sonnet-5-5', parentId: parent.id });

    expect(mgr.list().map((s) => s.id)).toEqual([parent.id]);
    expect(mgr.list({ includeChildren: true }).map((s) => s.id)).toContain(child.id);
    expect(mgr.latest()?.id).toBe(parent.id);

    parent.recordRead('/tmp/foo.ts', { mtimeMs: 1, hash: 'abc' });
    expect(parent.readSnapshot('/tmp/foo.ts')).toBeDefined();

    mgr.rename(parent.id, 'Paystack Checkout');
    expect(mgr.load(parent.id).title).toBe('Paystack Checkout');

    // Reopening in a fresh SessionManager (resume) resets in-memory stale-read snapshots
    mgr.close();
    const mgr2 = new SessionManager({ dir, cwd: dir, samcodeVersion: '0.1.0' });
    const resumed = mgr2.load(parent.id);
    expect(resumed.title).toBe('Paystack Checkout');
    expect(resumed.readSnapshot('/tmp/foo.ts')).toBeUndefined();

    expect(mgr2.delete(parent.id)).toBe(true);
    expect(mgr2.list()).toEqual([]);
    mgr2.close();
  });

  it('AC2: auto-generates <= 6 word titles with smallModel and falls back to first 50 chars on failure', async () => {
    expect(normalizeTitle('"Refactor billing & add Stripe webhook handling cleanly."')).toBe(
      'Refactor billing & add Stripe webhook',
    );
    expect(fallbackTitle('A'.repeat(70))).toBe(`${'A'.repeat(50)}…`);

    const dir = tempDir();
    const mgr = new SessionManager({ dir, cwd: dir, samcodeVersion: '0.1.0' });
    const s1 = mgr.create({ agent: 'build', model: 'anthropic/claude-sonnet-5-5' });
    s1.addMessage({
      id: 'm1',
      sessionId: s1.id,
      role: 'user',
      createdAt: '2026-12-15T10:00:00Z',
      agent: 'build',
      parts: [{ type: 'text', text: 'Please add Paystack checkout webhook verification' }],
    });

    const mock = new MockLanguageModel([text('Paystack checkout webhook verification')]);
    const title1 = await generateSessionTitle({
      session: s1,
      models: { getModel: async () => mock },
      smallModel: 'anthropic/claude-haiku-4-5',
    });
    expect(title1).toBe('Paystack checkout webhook verification');
    expect(s1.title).toBe('Paystack checkout webhook verification');

    // Fallback when smallModel fails
    const s2 = mgr.create({ agent: 'build', model: 'anthropic/claude-sonnet-5-5' });
    s2.addMessage({
      id: 'm2',
      sessionId: s2.id,
      role: 'user',
      createdAt: '2026-12-15T10:00:00Z',
      agent: 'build',
      parts: [{ type: 'text', text: 'Fix login redirect bug on Safari mobile' }],
    });
    const failMock = new MockLanguageModel([rateLimited()]);
    const title2 = await generateSessionTitle({
      session: s2,
      models: { getModel: async () => failMock },
    });
    expect(title2).toBe('Fix login redirect bug on Safari mobile');
    mgr.close();
  });

  it('AC3: exports Markdown (<details> + diff fences) and versioned JSON with all secrets redacted', async () => {
    const dir = tempDir();
    const mgr = new SessionManager({ dir, cwd: dir, samcodeVersion: '0.1.0' });
    const s = mgr.create({ agent: 'build', model: 'anthropic/claude-sonnet-5-5', title: 'Debug key sk-ant-secret123' });
    s.addMessage({
      id: 'u1',
      sessionId: s.id,
      role: 'user',
      createdAt: '2026-12-15T10:00:00Z',
      agent: 'build',
      parts: [{ type: 'text', text: 'Using Bearer supersecret_token_999 and AIzaSyD1234567890' }],
    });
    s.addMessage({
      id: 'a1',
      sessionId: s.id,
      role: 'assistant',
      createdAt: '2026-12-15T10:00:05Z',
      agent: 'build',
      model: 'anthropic/claude-sonnet-5-5',
      parts: [
        {
          type: 'tool_call',
          callId: 'call_1',
          tool: 'edit',
          input: { path: 'app.ts', apiKey: 'sk-live-secret999' },
          state: 'completed',
          output: 'Edited app.ts',
          meta: { diff: '-const key = "sk-old-123";\n+const key = process.env.KEY;' },
        },
        { type: 'text', text: 'Done!' },
      ],
    });
    s.sync();

    const client = new InProcessCoreClient({ sessions: mgr });
    const md = await client.exportSession(s.id, 'md');
    expect(md).toContain('# Debug key [REDACTED]');
    expect(md).toContain('<details>');
    expect(md).toContain('```diff');
    expect(md).not.toContain('sk-ant-secret123');
    expect(md).not.toContain('supersecret_token_999');
    expect(md).not.toContain('AIzaSyD1234567890');
    expect(md).not.toContain('sk-live-secret999');
    expect(md).not.toContain('sk-old-123');
    expect(md).toContain(REDACTED);

    const jsonStr = await client.exportSession(s.id, 'json');
    expect(jsonStr).not.toContain('sk-ant-secret123');
    expect(jsonStr).not.toContain('sk-live-secret999');
    const parsed = JSON.parse(jsonStr) as { v: number; records: unknown[] };
    expect(parsed.v).toBe(1);
    expect(parsed.records.length).toBeGreaterThanOrEqual(4);

    // Direct helpers match
    expect(exportSessionMarkdown(s.detail())).toBe(md);
    expect(exportSessionJson(mgr.readRecords(s.id))).toBe(jsonStr);
    mgr.close();
  });
});
