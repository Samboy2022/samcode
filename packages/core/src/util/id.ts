/**
 * Prefixed ULIDs ([S13] §1): `ses_`, `msg_`, `call_`, `ckp_` (+ `turn_`, `req_` for turn and
 * request ids, D19). A ULID is 48 bits of milliseconds + 80 random bits in Crockford base32, so ids
 * sort by creation time. Ids made in the same millisecond stay ordered (monotonic increment).
 */
import { randomBytes } from 'node:crypto';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export type IdPrefix = 'ses' | 'msg' | 'call' | 'ckp' | 'turn' | 'req';

let lastTime = -1;
let lastRandom: number[] = [];

function encodeTime(ms: number): string {
  let out = '';
  for (let i = 0; i < 10; i++) {
    out = (ALPHABET[ms % 32] as string) + out;
    ms = Math.floor(ms / 32);
  }
  return out;
}

function nextRandom(ms: number): number[] {
  if (ms === lastTime) {
    // Same millisecond: increment the previous random part (base-32 digits, carry to the left).
    const r = [...lastRandom];
    for (let i = r.length - 1; i >= 0; i--) {
      if ((r[i] as number) < 31) {
        r[i] = (r[i] as number) + 1;
        break;
      }
      r[i] = 0;
    }
    lastRandom = r;
    return r;
  }
  lastTime = ms;
  lastRandom = [...randomBytes(16)].map((b) => b % 32);
  return lastRandom;
}

/** A ULID (26 chars). `now` is injectable for tests. */
export function ulid(now: number = Date.now()): string {
  return (
    encodeTime(now) +
    nextRandom(now)
      .map((d) => ALPHABET[d])
      .join('')
  );
}

export function newId(prefix: IdPrefix, now?: number): string {
  return `${prefix}_${ulid(now)}`;
}

export const ID_PATTERN = /^(ses|msg|call|ckp|turn|req)_[0-9A-HJKMNP-TV-Z]{26}$/;
