/** Package name, used in diagnostics and by the scaffold test. */
export const PACKAGE_NAME = '@samcode-code/core';

export { type CoreAPI, InProcessCoreClient, type InProcessCoreClientOptions } from './api/core-api.js';
export * from './api/schemas.js';
export type * from './api/types.js';
export { EventBus, type EventBusOptions, type EventListener, matchesFilter } from './bus/bus.js';
export {
  type ErrorData,
  type EventFilter,
  isSamCodeEventType,
  SAMCODE_EVENT_TYPES,
  type SamCodeEvent,
  type SamCodeEventDataMap,
  type SamCodeEventOf,
  type SamCodeEventType,
  type Unsubscribe,
} from './bus/events.js';
export { type LoadedConfig, loadUserConfig, parseConfig } from './config/load.js';
export {
  ConfigSchema,
  type ProviderConfig,
  type ProviderModelConfig,
  type ReasoningEffort,
  type SamCodeConfig,
} from './config/schema.js';
export { type SubstituteContext, substitute } from './config/substitute.js';
export {
  type AuthStatus,
  AuthStore,
  type AuthStoreOptions,
  type DeviceFlowAuth,
  type KeySource,
  openSecretBackend,
  type ResolvedKey,
} from './provider/auth.js';
export {
  EncryptedFileBackend,
  KEYRING_SERVICE,
  KeyringBackend,
  machineSecret,
  type SecretBackend,
} from './provider/auth-backends.js';
export { KEY_PROBES, type OpenRouterOAuthOptions, openRouterOAuth, verifyKey } from './provider/auth-login.js';
export {
  DEFAULT_REMOTE_CATALOGUE,
  isChatOnly,
  ModelCatalog,
  type ModelCatalogOptions,
  type RefreshResult,
} from './provider/catalog.js';
export {
  configModelInfo,
  guessFamily,
  isPriceUnknown,
  type ResolvedProviderConfig,
  resolveProviderConfig,
} from './provider/custom.js';
export { loadMockScript, MockScriptFileSchema, testModelOverride } from './provider/mock/script-file.js';
export { isModelRef, parseModelRef } from './provider/model-ref.js';
export {
  BUILT_IN_PROVIDERS,
  type ModelFactory,
  type ProviderDef,
  type ProviderSettings,
  SAMCODE_PROVIDER_ID,
} from './provider/providers.js';
export {
  type CredentialSource,
  type CustomProviderSpec,
  envCredentials,
  type ModelOverride,
  ProviderRegistry,
  type ProviderRegistryOptions,
} from './provider/registry.js';
export { SessionManager, type SessionManagerOptions } from './session/manager.js';
export { type HeaderRecord, RECORD_VERSION, type SessionRecord, SessionRecordSchema } from './session/records.js';
export { Session, type SessionDeps } from './session/session.js';
export {
  ACTIVE_TURN_STATES,
  canTransition,
  END_TURN_STATES,
  isActiveTurnState,
  TURN_TRANSITIONS,
  type TurnStateListener,
  TurnStateMachine,
} from './session/turn-state.js';
export { JsonlWriter, readJsonl } from './storage/jsonl.js';
export { ERROR_CODES, type ErrorCode, type ErrorCodeInfo, isSamCodeError, SamCodeError } from './util/errors.js';
export { ID_PATTERN, type IdPrefix, newId, ulid } from './util/id.js';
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
