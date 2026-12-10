import { describe, expect, it } from 'vitest';
import { PACKAGE_NAME } from '../src/index.js';

describe('@samcode-code/plugin', () => {
  it('exposes its package name', () => {
    expect(PACKAGE_NAME).toBe('@samcode-code/plugin');
  });
});
