/**
 * Where stored keys live ([S09] §4, [S16] T4):
 * - `KeyringBackend`: the OS keychain via `@napi-rs/keyring` (service `samcode-code`, account `<provider>`).
 * - `EncryptedFileBackend`: fallback when there is no keychain (headless Linux without a secret
 *   service): `<data>/auth.json`, AES-256-GCM with a machine-derived key, file mode 0600.
 *
 * The machine-derived key stops a copied `auth.json` from being readable on another machine. It does
 * not protect against someone who can run code as you on this machine; the keychain is preferred.
 */
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir, hostname, userInfo } from 'node:os';
import { dirname } from 'node:path';

export const KEYRING_SERVICE = 'samcode-code';

export interface SecretBackend {
  readonly kind: 'keychain' | 'file';
  get(account: string): Promise<string | undefined>;
  set(account: string, secret: string): Promise<void>;
  /** True when something was deleted. */
  delete(account: string): Promise<boolean>;
}

interface KeyringModule {
  AsyncEntry: new (
    service: string,
    account: string,
  ) => {
    getPassword(): Promise<string | null>;
    setPassword(password: string): Promise<void>;
    deletePassword(): Promise<boolean>;
  };
}

export class KeyringBackend implements SecretBackend {
  readonly kind = 'keychain';
  constructor(
    private readonly keyring: KeyringModule,
    private readonly service = KEYRING_SERVICE,
  ) {}

  /** Loads `@napi-rs/keyring` and checks the platform store answers. Throws if there is no usable keychain. */
  static async open(service = KEYRING_SERVICE): Promise<KeyringBackend> {
    const keyring = (await import('@napi-rs/keyring')) as unknown as KeyringModule;
    const backend = new KeyringBackend(keyring, service);
    await backend.get('__samcode_probe__'); // a missing secret service throws here
    return backend;
  }

  async get(account: string): Promise<string | undefined> {
    return (await new this.keyring.AsyncEntry(this.service, account).getPassword()) ?? undefined;
  }
  async set(account: string, secret: string): Promise<void> {
    await new this.keyring.AsyncEntry(this.service, account).setPassword(secret);
  }
  async delete(account: string): Promise<boolean> {
    try {
      return await new this.keyring.AsyncEntry(this.service, account).deletePassword();
    } catch {
      return false; // "no entry" is reported as an error on some platforms
    }
  }
}

interface EncryptedEntry {
  iv: string;
  tag: string;
  data: string;
}
interface AuthFile {
  v: 1;
  salt: string;
  entries: Record<string, EncryptedEntry>;
}

/** Stable facts about this machine and user; never written anywhere. */
export function machineSecret(): string {
  let machineId = '';
  for (const file of ['/etc/machine-id', '/var/lib/dbus/machine-id']) {
    try {
      machineId = readFileSync(file, 'utf8').trim();
      break;
    } catch {
      // not Linux, or not readable
    }
  }
  let user = '';
  try {
    user = userInfo().username;
  } catch {
    // some containers have no passwd entry
  }
  return [process.platform, hostname(), user, homedir(), machineId].join('\u0000');
}

export class EncryptedFileBackend implements SecretBackend {
  readonly kind = 'file';
  constructor(
    readonly file: string,
    private readonly secret: string = machineSecret(),
  ) {}

  async get(account: string): Promise<string | undefined> {
    const doc = await this.#read();
    const entry = doc?.entries[account];
    if (doc === undefined || entry === undefined) return undefined;
    try {
      const decipher = createDecipheriv('aes-256-gcm', this.#key(doc.salt), Buffer.from(entry.iv, 'base64'));
      decipher.setAuthTag(Buffer.from(entry.tag, 'base64'));
      return Buffer.concat([decipher.update(Buffer.from(entry.data, 'base64')), decipher.final()]).toString('utf8');
    } catch {
      return undefined; // other machine or tampered: treat as not stored
    }
  }

  async set(account: string, value: string): Promise<void> {
    const doc = (await this.#read()) ?? { v: 1, salt: randomBytes(16).toString('base64'), entries: {} };
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.#key(doc.salt), iv);
    const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    doc.entries[account] = {
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      data: data.toString('base64'),
    };
    await this.#write(doc);
  }

  async delete(account: string): Promise<boolean> {
    const doc = await this.#read();
    if (doc?.entries[account] === undefined) return false;
    delete doc.entries[account];
    await this.#write(doc);
    return true;
  }

  #key(salt: string): Buffer {
    return scryptSync(this.secret, Buffer.from(salt, 'base64'), 32);
  }

  async #read(): Promise<AuthFile | undefined> {
    try {
      const doc = JSON.parse(await readFile(this.file, 'utf8')) as AuthFile;
      return doc.v === 1 && typeof doc.salt === 'string' && typeof doc.entries === 'object' ? doc : undefined;
    } catch {
      return undefined;
    }
  }

  async #write(doc: AuthFile): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true, mode: 0o700 });
    const tmp = `${this.file}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(doc), { mode: 0o600 });
    await rename(tmp, this.file);
    await chmod(this.file, 0o600).catch(() => {}); // no-op on Windows
  }
}
