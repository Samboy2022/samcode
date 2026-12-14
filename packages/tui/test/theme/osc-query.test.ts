import { describe, expect, it } from 'vitest';
import { queryOsc11 } from '../../src/theme/detect.js';
import { FakeStdin, FakeStdout } from '../helpers.js';

describe('queryOsc11 stdin handling', () => {
  it('reads the reply like Ink does and leaves stdin out of flowing mode', async () => {
    const stdin = new FakeStdin();
    const stdout = new FakeStdout();
    const result = queryOsc11({
      stdin: stdin as unknown as NodeJS.ReadStream,
      stdout: stdout as unknown as NodeJS.WriteStream,
    });
    expect(stdout.output).toBe('\u001b]11;?\u0007');
    // A 'data' listener would put stdin in flowing mode; under Bun, Ink then gets no key presses.
    expect(stdin.listenerCount('data')).toBe(0);
    stdin.write('\u001b]11;rgb:ffff/ffff/ffff\u0007');
    await expect(result).resolves.toBe('light');
    expect(stdin.listenerCount('readable')).toBe(0);
  });
});
