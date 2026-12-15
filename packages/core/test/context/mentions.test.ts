import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  builtinRules,
  MAX_MENTION_LINES,
  MentionResolver,
  parseMentions,
  RulePermissionEngine,
  StubPermissionEngine,
} from '../../src/index.js';

const dirs: string[] = [];
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'samcode-mentions-'));
  dirs.push(d);
  return d;
}

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('Task 5.3 — MentionResolver and attachments (S8.3)', () => {
  it('AC1: resolves @file, @file#L10-40, @dir/, and @https://… (asking permission)', async () => {
    const dir = tempDir();
    mkdirSync(join(dir, 'src'));
    const lines = Array.from({ length: 50 }, (_, i) => `line-${i + 1}`);
    writeFileSync(join(dir, 'src/app.ts'), lines.join('\n'));
    writeFileSync(join(dir, 'src/util.ts'), 'export const u = 1;\n');

    expect(parseMentions('email a@b.com and @src/app.ts#L10-12 and @src/ and @https://example.com/docs')).toEqual([
      { raw: '@src/app.ts#L10-12', kind: 'path', target: 'src/app.ts', range: [10, 12] },
      { raw: '@src/', kind: 'path', target: 'src/' },
      { raw: '@https://example.com/docs', kind: 'url', target: 'https://example.com/docs' },
    ]);

    const asked: string[] = [];
    const resolver = new MentionResolver({
      cwd: dir,
      permissions: new RulePermissionEngine({
        projectDir: dir,
        layers: [{ name: 'builtin', rules: builtinRules() }],
      }),
      askPermission: async (req) => {
        asked.push(req.tool);
        return { answer: 'once' };
      },
      fetch: (async () => new Response('# Docs\nHello web', { status: 200 })) as unknown as typeof globalThis.fetch,
    });

    const res = await resolver.resolve(
      [{ type: 'text', text: 'Inspect @src/app.ts#L10-12 and @src/ and @https://example.com/docs' }],
      { sessionId: 'ses_1', mode: 'default', vision: false },
    );

    expect(res.warnings).toEqual([]);
    expect(asked).toEqual(['web_fetch']);
    const joined = res.parts.map((p) => (p.type === 'text' ? p.text : '')).join('\n');
    expect(joined).toContain('line-10\nline-11\nline-12');
    expect(joined).not.toContain('line-13');
    expect(joined).toContain('<mention dir="src/">');
    expect(joined).toContain('app.ts');
    expect(joined).toContain('util.ts');
    expect(joined).toContain('<mention url="https://example.com/docs">');
    expect(joined).toContain('Hello web');
  });

  it('AC2: truncates files > 2,000 lines with a note', async () => {
    const dir = tempDir();
    const big = Array.from({ length: MAX_MENTION_LINES + 50 }, (_, i) => `row ${i + 1}`).join('\n');
    writeFileSync(join(dir, 'big.txt'), big);

    const resolver = new MentionResolver({ cwd: dir, permissions: new StubPermissionEngine('allow') });
    const res = await resolver.resolve([{ type: 'text', text: 'Look at @big.txt' }], {
      sessionId: 'ses_1',
      mode: 'default',
      vision: false,
    });

    const text = res.parts.map((p) => (p.type === 'text' ? p.text : '')).join('\n');
    expect(text).toContain('row 2000');
    expect(text).not.toContain('row 2001');
    expect(text).toContain('Truncated: showing first 2000 of 2050 lines');
  });

  it('AC3: protected files (.env) go through read permission rules', async () => {
    const dir = tempDir();
    writeFileSync(join(dir, '.env'), 'SECRET=top_secret_value\n');

    const resolver = new MentionResolver({
      cwd: dir,
      permissions: new RulePermissionEngine({
        projectDir: dir,
        layers: [{ name: 'builtin', rules: builtinRules() }],
      }),
    });

    const res = await resolver.resolve([{ type: 'text', text: 'Read @.env please' }], {
      sessionId: 'ses_1',
      mode: 'default',
      vision: false,
    });

    const text = res.parts.map((p) => (p.type === 'text' ? p.text : '')).join('\n');
    expect(text).not.toContain('top_secret_value');
    expect(res.warnings.length).toBeGreaterThan(0);
    expect(res.warnings[0]).toContain('.env');
  });

  it('sends images only to vision models and warns otherwise', async () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'shot.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));

    const resolver = new MentionResolver({ cwd: dir, permissions: new StubPermissionEngine('allow') });

    const nonVision = await resolver.resolve([{ type: 'text', text: 'Check @shot.png' }], {
      sessionId: 'ses_1',
      mode: 'default',
      vision: false,
    });
    expect(nonVision.parts.some((p) => p.type === 'image')).toBe(false);
    expect(nonVision.warnings[0]).toContain('does not support vision');

    const withVision = await resolver.resolve([{ type: 'text', text: 'Check @shot.png' }], {
      sessionId: 'ses_1',
      mode: 'default',
      vision: true,
    });
    expect(withVision.warnings).toEqual([]);
    expect(withVision.parts.some((p) => p.type === 'image' && p.mime === 'image/png')).toBe(true);
  });
});
