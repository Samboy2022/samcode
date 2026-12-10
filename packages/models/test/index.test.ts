import { describe, expect, it } from 'vitest';
import { PACKAGE_NAME } from '../src/index.js';

describe('@samcode-code/models', () => {
  it('exposes its package name', () => {
    expect(PACKAGE_NAME).toBe('@samcode-code/models');
  });
});
