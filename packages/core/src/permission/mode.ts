/**
 * Where the permission mode comes from ([S08] §3.4, [S10] §1): `--yolo` / `--mode` flag, then
 * `SAMCODE_PERMISSION_MODE`, then `permission.mode` in config, else `default`. `auto` is refused in
 * an untrusted folder unless the sandbox is on.
 */
import { SamCodeError } from '../util/errors.js';
import { type PermissionMode, PermissionModeSchema } from './rules.js';

export const PERMISSION_MODE_ENV = 'SAMCODE_PERMISSION_MODE';

export interface ModeSources {
  flag?: PermissionMode;
  env?: Record<string, string | undefined>;
  config?: PermissionMode;
  trusted: boolean;
  sandbox?: boolean;
}

export function resolvePermissionMode(s: ModeSources): {
  mode: PermissionMode;
  source: 'flag' | 'env' | 'config' | 'default';
} {
  const raw = s.env?.[PERMISSION_MODE_ENV];
  let env: PermissionMode | undefined;
  if (raw !== undefined && raw !== '') {
    const parsed = PermissionModeSchema.safeParse(raw);
    if (!parsed.success) {
      throw new SamCodeError('CONFIG_INVALID', `${PERMISSION_MODE_ENV}="${raw}" is not a permission mode.`, {
        hint: 'Use one of: default, acceptEdits, plan, auto.',
      });
    }
    env = parsed.data;
  }
  const picked =
    s.flag !== undefined
      ? { mode: s.flag, source: 'flag' as const }
      : env !== undefined
        ? { mode: env, source: 'env' as const }
        : s.config !== undefined
          ? { mode: s.config, source: 'config' as const }
          : { mode: 'default' as const, source: 'default' as const };
  assertModeAllowed(picked.mode, s.trusted, s.sandbox ?? false, picked.source);
  return picked;
}

/** Also used when the mode is switched during a session. */
export function assertModeAllowed(mode: PermissionMode, trusted: boolean, sandbox: boolean, source = 'flag'): void {
  if (mode !== 'auto' || trusted || sandbox) return;
  const from =
    source === 'env'
      ? ` (from ${PERMISSION_MODE_ENV})`
      : source === 'config'
        ? ' (from permission.mode in config)'
        : '';
  throw new SamCodeError('AUTO_MODE_REFUSED', `Auto mode${from} is refused: this folder is not trusted.`, {
    hint: 'Auto mode runs every command without asking, and an untrusted project could abuse that. Trust the folder first, turn the sandbox on, or use acceptEdits mode.',
  });
}
