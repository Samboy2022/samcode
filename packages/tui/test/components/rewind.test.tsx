import type { Message } from '@samcode-code/core';
import { render } from 'ink-testing-library';
import { describe, expect, it, vi } from 'vitest';
import { REWIND_LIMITATIONS_TEXT, RewindDialog } from '../../src/dialogs/Rewind.js';
import { ThemeProvider, themeContextValue } from '../../src/theme/context.js';
import { loadTheme } from '../../src/theme/engine.js';

const ctxValue = themeContextValue(loadTheme('samcode-dark', { depth: 'truecolor' }).theme);

function makeUserMsg(id: string, text: string): Message {
  return {
    id,
    sessionId: 'ses_1',
    role: 'user',
    createdAt: '2026-12-15T10:00:00Z',
    agent: 'build',
    parts: [{ type: 'text', text }],
  };
}

describe('RewindDialog (Task 5.8 / S9.2)', () => {
  it('renders user messages, three rewind modes, and limitations notice', async () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    const { lastFrame, stdin } = render(
      <ThemeProvider value={ctxValue}>
        <RewindDialog
          width={90}
          loadMessages={async () => [makeUserMsg('m1', 'First prompt'), makeUserMsg('m2', 'Second prompt')]}
          onConfirm={onConfirm}
          onClose={onClose}
        />
      </ThemeProvider>,
    );

    await vi.waitFor(() => {
      expect(lastFrame()).toContain('Second prompt');
    });
    expect(lastFrame()).toContain(REWIND_LIMITATIONS_TEXT.slice(0, 40));

    // Select first (most recent) message -> shows 3 modes
    stdin.write('\r');
    await vi.waitFor(() => {
      expect(lastFrame()).toContain('1. Files + conversation');
      expect(lastFrame()).toContain('2. Conversation only');
      expect(lastFrame()).toContain('3. Files only');
    });

    // Pick mode 1
    stdin.write('1');
    expect(onConfirm).toHaveBeenCalledWith({
      messageId: 'm2',
      messageText: 'Second prompt',
      files: true,
      conversation: true,
    });
  });
});
