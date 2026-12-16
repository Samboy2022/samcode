import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createLogger,
  exportSessionJson,
  exportSessionMarkdown,
  logFileName,
  REDACTED,
  redact,
  redactString,
  Session,
} from '../../src/index.js';

const dirs: string[] = [];
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'samcode-redact-'));
  dirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('Security redaction across logs, exports, and diagnostics ([S16] T4 & §7, Task 8.2)', () => {
  const ANTHROPIC_KEY = 'sk-ant-api03-verySecretKeyValue1234567890';
  const OPENAI_KEY = 'sk-proj-anotherSecretKeyValue1234567890';
  const GOOGLE_KEY = 'AIzaSyD-SecretGoogleKeyValue1234567890';

  it('redacts secrets in logger output files', () => {
    const dir = tempDir();
    const logger = createLogger({ dir, level: 'debug' });
    logger.info('provider call', {
      apiKey: ANTHROPIC_KEY,
      note: `using ${OPENAI_KEY} and ${GOOGLE_KEY}`,
    });
    const text = readFileSync(join(dir, logFileName(new Date())), 'utf8');
    expect(text).not.toContain(ANTHROPIC_KEY);
    expect(text).not.toContain(OPENAI_KEY);
    expect(text).not.toContain(GOOGLE_KEY);
    expect(text).toContain(REDACTED);
  });

  it('redacts secrets in Markdown and JSON session exports', () => {
    const s = Session.create(
      { id: 'ses_red', cwd: '/work', createdAt: '2026-12-16T00:00:00Z', samcodeVersion: '1.0.0' },
      { agent: 'build', model: 'anthropic/claude-sonnet-5-5' },
      {},
    );
    s.addMessage({
      id: 'msg_1',
      sessionId: 'ses_red',
      role: 'user',
      createdAt: '2026-12-16T00:00:01Z',
      agent: 'build',
      parts: [{ type: 'text', text: `My key is ${ANTHROPIC_KEY}` }],
    });
    const md = exportSessionMarkdown(s.detail());
    expect(md).not.toContain(ANTHROPIC_KEY);
    expect(md).toContain(REDACTED);

    const firstMsg = s.messages[0];
    expect(firstMsg).toBeDefined();
    const json = exportSessionJson(firstMsg ? [{ v: 1, kind: 'message', message: firstMsg }] : []);
    expect(json).not.toContain(ANTHROPIC_KEY);
    expect(json).toContain(REDACTED);
  });

  it('redacts secrets in structured diagnostic payloads (/bug)', () => {
    const diag = redact({
      authorization: `Bearer ${OPENAI_KEY}`,
      token: GOOGLE_KEY,
      nested: { message: `failed with ${ANTHROPIC_KEY}` },
    });
    const serialized = JSON.stringify(diag);
    expect(serialized).not.toContain(ANTHROPIC_KEY);
    expect(serialized).not.toContain(OPENAI_KEY);
    expect(serialized).not.toContain(GOOGLE_KEY);
    expect(redactString(`token=${OPENAI_KEY}`)).not.toContain(OPENAI_KEY);
  });
});
