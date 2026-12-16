import { describe, expect, it } from 'vitest';
import { isSamCodeEventType, SAMCODE_EVENT_TYPES } from '../../src/bus/events.js';
import { HAS_SPECS, specSection } from '../specs.js';

/** Event names listed in [S05] §6, with `a.b|c` expanded to `a.b`, `a.c`. */
function specEventNames(): string[] {
  const section = specSection('05-ARCHITECTURE.md', '6. Events');
  const firstParagraph = section.split('\n\n')[1] ?? '';
  const names: string[] = [];
  for (const [, raw] of firstParagraph.matchAll(/`([a-z.|]+)`/g)) {
    if (raw === undefined) continue;
    const [head, ...alts] = raw.split('|');
    if (head === undefined) continue;
    names.push(head);
    const prefix = head.slice(0, head.lastIndexOf('.') + 1);
    for (const alt of alts) names.push(prefix + alt);
  }
  return names;
}

describe('SamCodeEvent names ([S05] §6)', () => {
  it.skipIf(!HAS_SPECS)('match the spec exactly, in order', () => {
    const fromSpec = specEventNames();
    expect(fromSpec.length).toBeGreaterThan(20);
    expect([...SAMCODE_EVENT_TYPES]).toEqual(fromSpec);
  });

  it('isSamCodeEventType accepts known names only', () => {
    expect(isSamCodeEventType('tool.completed')).toBe(true);
    expect(isSamCodeEventType('tool.finished')).toBe(false);
  });
});
