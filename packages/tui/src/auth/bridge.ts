/**
 * What `/login` and `/logout` need ([S11] §4). CoreAPI has no auth methods ([S05] §4), so the host
 * (the CLI) passes these in, built on the same AuthStore/verifyKey/OAuth code as `samcode auth`.
 * Keys pass through `loginWithKey` only: the TUI never stores, shows or logs them.
 */
export interface AuthProviderRow {
  id: string;
  name: string;
  /** A key (or other credential) is available now. */
  configured: boolean;
  /** Where the key comes from: env, config, keychain, file… */
  source?: string;
  /** Takes a pasted API key. */
  loginable: boolean;
  /** Offers browser login (OpenRouter OAuth). */
  browser: boolean;
  /** Why it is not loginable (local provider, cloud credentials…). */
  note?: string;
}

export interface AuthBridge {
  providers(): Promise<AuthProviderRow[]>;
  /** Verify the key with the provider, then save it. Resolves with a message for the user. */
  loginWithKey(provider: string, key: string, signal?: AbortSignal): Promise<string>;
  /** Browser login; `onUrl` shows the URL in case the browser does not open. */
  loginWithBrowser(provider: string, onUrl: (url: string) => void, signal?: AbortSignal): Promise<string>;
  /** Remove the saved key. Resolves with a message for the user. */
  logout(provider: string): Promise<string>;
}
