/** Package name, used in diagnostics and by the scaffold test. */
export const PACKAGE_NAME = '@samcode-code/core';

export { ERROR_CODES, type ErrorCode, type ErrorCodeInfo, isSamCodeError, SamCodeError } from './util/errors.js';
export {
  createLogger,
  type LogFields,
  type Logger,
  type LoggerOptions,
  type LogLevel,
  logFileName,
} from './util/logger.js';
export { type PathContext, projectDataDir, projectHash, resolvePaths, type SamCodePaths } from './util/paths.js';
export { isSecretKey, REDACTED, redact, redactString } from './util/redact.js';
