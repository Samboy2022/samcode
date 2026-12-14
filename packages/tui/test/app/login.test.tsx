import { render } from 'ink';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/app.js';
import type { AuthBridge, AuthProviderRow } from '../../src/auth/bridge.js';
import { loginChoices } from '../../src/dialogs/LoginDialog.js';
import { FakeClient, FakeStdin, FakeStdout, plain, Themed, tick } from '../helpers.js';

const ROWS: AuthProviderRow[] = [
  { id: 'openrouter', name: 'OpenRouter', configured: false, loginable: true, browser: true },
  { id: 'anthropic', name: 'Anthropic', configured: true, source: 'keychain', loginable: true, browser: false },
  {
    id: 'ollama',
    name: 'Ollama',
    configured: true,
    loginable: false,
    browser: false,
    note: 'Runs locally; no login needed.',
  },
];

function fakeBridge(o: { failKey?: string } = {}) {
  const calls: string[] = [];
  const bridge: AuthBridge = {
    providers: async () => ROWS,
    loginWithKey: async (p, key) => {
      calls.push(`key ${p} ${key.length}`);
      if (key === o.failKey) throw Object.assign(new Error('The key was rejected.'), { hint: 'Copy it again.' });
      return `${p} key verified and saved to the OS keychain.`;
    },
    loginWithBrowser: async (p, onUrl) => {
      calls.push(`browser ${p}`);
      onUrl('https://openrouter.ai/auth?x');
      return `${p} key verified and saved to the OS keychain.`;
    },
    logout: async (p) => {
      calls.push(`logout ${p}`);
      return `Removed the saved ${p} key.`;
    },
  };
  return { bridge, calls };
}

const instances: { unmount: () => void }[] = [];
afterEach(() => {
  for (const i of instances.splice(0)) i.unmount();
});

function mount(bridge?: AuthBridge) {
  const stdout = new FakeStdout();
  const stdin = new FakeStdin();
  const client = new FakeClient();
  instances.push(
    render(
      <Themed>
        <App
          client={client.asCore()}
          cwd="/w"
          project="w"
          model="mock/m"
          frameMs={0}
          {...(bridge ? { auth: bridge } : {})}
        />
      </Themed>,
      {
        stdout: stdout as unknown as NodeJS.WriteStream,
        stdin: stdin as unknown as NodeJS.ReadStream,
        exitOnCtrlC: false,
        patchConsole: false,
      },
    ),
  );
  const type = async (...keys: string[]) => {
    for (const k of keys) {
      stdin.write(k);
      await tick(80);
    }
  };
  return { stdout, type, client };
}

describe('/login and /logout', () => {
  it('lists providers with their status, loginable ones first', async () => {
    const { bridge } = fakeBridge();
    const { stdout, type } = mount(bridge);
    await tick();
    await type('/login', '\r');
    const out = plain(stdout.output);
    expect(out).toContain('Log in');
    expect(out).toMatch(/openrouter\s+not set/);
    expect(out).toMatch(/anthropic\s+✓ keychain/);
    expect(out).toContain('Runs locally; no login needed.');
  });

  it('pastes a key masked, verifies it and reports success', async () => {
    const { bridge, calls } = fakeBridge();
    const { stdout, type } = mount(bridge);
    await tick();
    await type('/login anthropic', '\r', 'sk-ant-SECRET123', '\r');
    const out = plain(stdout.output);
    expect(out).toContain('Paste your anthropic API key');
    expect(out).toContain('••••••••••••••••');
    expect(out).not.toContain('SECRET123');
    expect(calls).toEqual(['key anthropic 16']);
    expect(out).toContain('✓ anthropic key verified and saved to the OS keychain.');
  });

  it('shows a rejected key in the dialog and lets the user try again', async () => {
    const { bridge, calls } = fakeBridge({ failKey: 'bad' });
    const { stdout, type } = mount(bridge);
    await tick();
    await type('/login anthropic', '\r', 'bad', '\r');
    // Under load the verify round-trip can take longer than one tick.
    await vi.waitFor(() => expect(plain(stdout.output)).toContain('The key was rejected.'));
    await type('good-key', '\r');
    await vi.waitFor(() => expect(calls).toEqual(['key anthropic 3', 'key anthropic 8']));
    await vi.waitFor(() => expect(plain(stdout.output)).toContain('✓ anthropic key verified'));
  });

  it('offers browser login for OpenRouter and shows the URL', async () => {
    const { bridge, calls } = fakeBridge();
    const { stdout, type } = mount(bridge);
    await tick();
    await type('/login', '\r', '\r');
    expect(plain(stdout.output)).toContain('1. Log in with your browser');
    await type('1');
    expect(calls).toEqual(['browser openrouter']);
    expect(plain(stdout.output)).toContain('openrouter key verified');
  });

  it('/logout lists only stored keys and removes the chosen one', async () => {
    const { bridge, calls } = fakeBridge();
    const { stdout, type } = mount(bridge);
    await tick();
    await type('/logout', '\r', '\r');
    expect(calls).toEqual(['logout anthropic']);
    expect(plain(stdout.output)).toContain('Removed the saved anthropic key.');
  });

  it('explains how to log in when the host gives no bridge', async () => {
    const { stdout, type } = mount();
    await tick();
    await type('/login', '\r');
    expect(plain(stdout.output)).toContain('samcode auth login');
  });

  it('filters choices; logout pool is stored keys only', () => {
    expect(loginChoices(ROWS, 'login', '').map((r) => r.id)).toEqual(['openrouter', 'anthropic', 'ollama']);
    expect(loginChoices(ROWS, 'login', 'anth').map((r) => r.id)).toEqual(['anthropic']);
    expect(loginChoices(ROWS, 'logout', '').map((r) => r.id)).toEqual(['anthropic']);
  });
});
