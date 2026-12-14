/** `samcode auth login|logout|list [provider]` ([S11] §5, [S09] §4, Task 2.4). */
import { KEY_PROBES, openRouterOAuth, SamCodeError, verifyKey } from '@samcode-code/core';
import { type CliContext, loadCliCore } from '../core.js';

const WHERE = { keychain: 'the OS keychain', file: 'the encrypted key file' } as const;

function unknownProvider(id: string, known: string[]): SamCodeError {
  return new SamCodeError('PROVIDER_UNKNOWN', `"${id}" is not a known provider.`, {
    hint: `Providers you can log in to: ${known.join(', ')}.`,
  });
}

export async function authLogin(providerArg: string | undefined, ctx: CliContext, out: (t: string) => void) {
  const { auth, registry } = loadCliCore(ctx);
  const loginable = registry.providerIds().filter((id) => KEY_PROBES[id] !== undefined);
  const prompt = ctx.prompt;
  if (prompt === undefined) throw new Error('no prompter');
  const provider = providerArg ?? (await prompt.text(`Provider (${loginable.join(', ')}): `));
  if (!registry.providerIds().includes(provider)) throw unknownProvider(provider, loginable);
  if (!loginable.includes(provider)) {
    throw new SamCodeError('AUTH_FAILED', `${provider} does not use a pasted API key.`, {
      hint:
        provider === 'ollama' || provider === 'lmstudio'
          ? `${provider} runs locally and needs no login.`
          : `Use your cloud credentials (see docs/user/authentication.md).`,
    });
  }

  let key: string;
  const useBrowser = provider === 'openrouter' && !/^n/i.test(await prompt.text('Log in with your browser? [Y/n] '));
  if (useBrowser) {
    key = await openRouterOAuth({
      openBrowser: ctx.openBrowser ?? (() => {}),
      onUrl: (url) => out(`Opening your browser to log in to OpenRouter.\nIf it does not open, visit:\n${url}\n`),
      fetch: ctx.fetch,
    });
  } else {
    key = await prompt.secret(`Paste your ${provider} API key: `);
    if (key === '') throw new SamCodeError('AUTH_FAILED', 'No key entered; nothing was saved.');
  }
  await verifyKey(provider, key, { fetch: ctx.fetch });
  const where = await auth.save(provider, key);
  out(`✓ ${provider} key verified and saved to ${WHERE[where]}.\n`);
  const active = await auth.resolve(provider);
  if (active?.source === 'env') {
    out(`Note: ${active.envVar} is set in your environment and takes precedence over the saved key.\n`);
  }
  return 0;
}

export async function authLogout(provider: string | undefined, ctx: CliContext, out: (t: string) => void) {
  const { auth, registry } = loadCliCore(ctx);
  if (provider === undefined) {
    throw new SamCodeError('AUTH_FAILED', 'Say which provider to log out of.', {
      hint: 'samcode auth logout <provider>',
    });
  }
  if (!registry.providerIds().includes(provider)) throw unknownProvider(provider, registry.providerIds());
  const removed = await auth.remove(provider);
  out(removed ? `Removed the saved ${provider} key.\n` : `No saved ${provider} key.\n`);
  const still = await auth.resolve(provider);
  if (still !== undefined) {
    const from = still.source === 'env' ? `the ${still.envVar} environment variable` : `your ${still.source}`;
    out(`A ${provider} key is still available from ${from}.\n`);
  }
  return 0;
}

export async function authList(provider: string | undefined, ctx: CliContext, out: (t: string) => void) {
  const { auth, registry } = loadCliCore(ctx);
  const ids = provider === undefined ? registry.providerIds() : [provider];
  if (provider !== undefined && !registry.providerIds().includes(provider)) {
    throw unknownProvider(provider, registry.providerIds());
  }
  const rows = await auth.status(ids);
  const label = (r: (typeof rows)[number]) => {
    if (r.auth === 'none') return 'local, no key needed';
    if (r.auth === 'cloud-credentials') return 'cloud credentials (env / CLI login)';
    if (r.auth === 'samcode-cloud') return 'SamCode Cloud';
    if (!r.configured) return 'not set';
    return r.source === 'env' ? `env (${r.envVar})` : (r.source as string);
  };
  const width = Math.max(8, ...rows.map((r) => r.id.length));
  out(`${'PROVIDER'.padEnd(width)}  KEY  SOURCE\n`);
  for (const r of rows) out(`${r.id.padEnd(width)}  ${r.configured ? '✓' : '✗'}    ${label(r)}\n`);
  return 0;
}
