/**
 * What the input box needs from the host ([S04] S6.4), supplied by the CLI like `AuthBridge`
 * (`CoreAPI` has no such methods): persisted history, the project's files for `@`, `!` shell runs
 * and image files for attachments. Each one is optional; without it the feature says so or is off.
 */
import type { UserShellResult } from '@samcode-code/core';

export interface InputHistoryStore {
  /** Oldest first. */
  load(): Promise<string[]>;
  append(text: string): Promise<void>;
}

export interface InputServices {
  history?: InputHistoryStore;
  /** Project files, relative, `.gitignore` and `ignore` config respected. */
  listFiles?: (signal?: AbortSignal) => Promise<string[]>;
  /** `!command`: runs in the project folder (hard-deny list applies). */
  runShell?: (command: string, signal: AbortSignal) => Promise<UserShellResult>;
  /** An image file as base64 for an attachment, or undefined when it is not a readable image. */
  readImage?: (path: string) => Promise<{ data: string; mime: string } | undefined>;
}

export const IMAGE_EXT = /\.(png|jpe?g|gif|webp)$/i;
