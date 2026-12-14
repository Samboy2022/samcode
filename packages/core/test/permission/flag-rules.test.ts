import { describe, expect, it } from 'vitest';
import { flagRules, parseFlagRule } from '../../src/permission/flag-rules.js';

describe('--allow / --deny rules ([S14] §1)', () => {
  it('parses tool and tool(pattern)', () => {
    expect(parseFlagRule('edit')).toEqual({ tool: 'edit', pattern: '*' });
    expect(parseFlagRule('bash(npm test*)')).toEqual({ tool: 'bash', pattern: 'npm test*' });
    expect(parseFlagRule(' web_fetch( docs.example.com ) ')).toEqual({
      tool: 'web_fetch',
      pattern: 'docs.example.com',
    });
    expect(parseFlagRule('bash()')).toEqual({ tool: 'bash', pattern: '*' });
    expect(parseFlagRule('bash(echo (a))')).toEqual({ tool: 'bash', pattern: 'echo (a)' });
    expect(parseFlagRule('mcp__github__*')).toEqual({ tool: 'mcp__github__*', pattern: '*' });
    expect(() => parseFlagRule('bash(npm')).toThrow(/is not a permission rule/);
    expect(() => parseFlagRule('')).toThrow(/is not a permission rule/);
  });

  it('builds the flags layer; deny wins on the same pattern; unknown tools are refused', () => {
    expect(flagRules(['edit', 'bash(npm test*)', 'bash(npm run lint)'], ['bash(npm test*)'])).toEqual({
      edit: { '*': 'allow' },
      bash: { 'npm test*': 'deny', 'npm run lint': 'allow' },
    });
    expect(flagRules()).toEqual({});
    expect(() => flagRules(['shell(ls)'])).toThrow(expect.objectContaining({ code: 'CONFIG_INVALID' }));
  });
});
