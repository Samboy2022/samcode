/** Package name, used in diagnostics and by the scaffold test. */
export const PACKAGE_NAME = '@samcode-code/core';

export { wrapToolOutput } from './agent/history.js';
export {
  AGENT_PROMPTS,
  BUILT_IN_AGENTS,
  type BuiltInAgentName,
  FAMILY_PROMPTS,
  PROMPT_FAMILIES,
  type PromptFamily,
  promptFamilyFor,
  promptForAgent,
  promptForFamily,
  TOOL_USAGE_GUIDE,
} from './agent/prompts/index.js';
export { QuestionBroker, type QuestionRequest } from './agent/question-broker.js';
export {
  type AgentDef,
  type AgentMode,
  AgentRegistry,
  type AgentRegistryOptions,
  assertModelAllowedForAgent,
  BUILTIN_AGENT_DEFS,
  isToolAllowedForAgent,
} from './agent/registry.js';
export { callKey, type ObservedCall, RepetitionDetector, stuckMessage } from './agent/repetition.js';
export { AgentRunner, type AgentRunnerOptions, DEFAULT_MAX_STEPS, type TurnResult } from './agent/runner.js';
export {
  CustomAgentFrontMatterSchema,
  draftCustomAgent,
  hasRelaxingPermissions,
  KNOWN_AGENT_FRONTMATTER_KEYS,
  KNOWN_TOOL_NAMES,
  type LoadCustomAgentsOptions,
  loadCustomAgents,
  type ParsedCustomAgent,
  parseCustomAgentMarkdown,
  stripRelaxingPermissions,
} from './agent/schema.js';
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
export {
  type CheckpointInfo,
  CheckpointStore,
  type CheckpointStoreOptions,
  type RestoreResult,
} from './checkpoint/store.js';
export {
  type CustomCommandDef,
  CustomCommandFrontMatterSchema,
  commandNameFromPath,
  type ExpandCommandOptions,
  type ExpandedCommand,
  expandCustomCommand,
  loadCustomCommands,
  splitCommandArgs,
  toCommandInfo,
} from './command/index.js';
export {
  configFileFor,
  keyPath,
  PROJECT_CONFIG_FILES,
  parseCliValue,
  SCHEMA_URL,
  writeConfigEdits,
} from './config/edit.js';
export { configJsonSchema, configReferenceMarkdown } from './config/json-schema.js';
export {
  CONFIG_DEFAULTS,
  CONFIG_LAYER_ORDER,
  type ConfigLayerName,
  envConfig,
  managedConfigPath,
} from './config/layers.js';
export {
  type LoadedConfig,
  loadUserConfig,
  parseConfig,
  readConfigFile,
  validateConfig,
} from './config/loader.js';
export {
  changedKeys,
  getPath,
  leafPaths,
  mergeConfig,
  mergeLayers,
  restrictProjectConfig,
  UNTRUSTED_PROJECT_KEYS,
} from './config/merge.js';
export { type LegacyMigrationOptions, type LegacyMigrationResult, migrateLegacyConfig } from './config/migrate.js';
export {
  type AgentConfig,
  ConfigSchema,
  HOOK_EVENTS,
  KNOWN_CONFIG_KEYS,
  type McpServerConfig,
  type ProviderConfig,
  type ProviderModelConfig,
  type ReasoningEffort,
  type SamCodeConfig,
  type UiConfig,
} from './config/schema.js';
export { type ConfigLayer, ConfigService, type ConfigServiceOptions } from './config/service.js';
export { type SubstituteContext, substitute } from './config/substitute.js';
export {
  type BuildContextInput,
  type BuiltContext,
  ContextBuilder,
  type ContextBuilderOptions,
  type ContextSections,
  messagesAfterCompaction,
  type SkillIndexEntry,
  usesAnthropicCaching,
} from './context/builder.js';
export {
  buildCompactionPrompt,
  type CompactOptions,
  Compactor,
  type CompactorConfig,
  type CompactorOptions,
  type CompactResult,
  DEFAULT_COMPACTION_THRESHOLD,
  DEFAULT_KEEP_RECENT_TURNS,
  estimateActiveTokens,
  PRUNE_KEEP_RECENT_TURNS,
  PRUNE_SUFFICIENT_SHARE,
  PRUNED_OUTPUT_PLACEHOLDER,
  pruneOldToolOutputs,
  turnStartIndices,
} from './context/compactor.js';
export {
  buildEnvironmentBlock,
  buildFileTree,
  type EnvironmentOptions,
  type GitSummary,
  MAX_GIT_STATUS_FILES,
  MAX_TREE_DEPTH,
  MAX_TREE_ENTRIES,
  parseGitStatusV2,
  readGitSummary,
  SECRET_ENV_PATTERN,
  stripSecretEnv,
} from './context/environment.js';
export {
  INIT_EXPLORE_PROMPT,
  type InitRulesOptions,
  type InitRulesResult,
  initAgentsFile,
} from './context/init.js';
export {
  MAX_MENTION_DIR_ENTRIES,
  MAX_MENTION_LINES,
  MAX_MENTION_URL_BYTES,
  MentionResolver,
  type MentionResolverOptions,
  type ParsedMention,
  parseMentions,
  type ResolvedMentions,
  type ResolveMentionsContext,
} from './context/mentions.js';
export {
  appendMemoryToRulesFile,
  expandImports,
  isAlwaysApplyMdc,
  type LoadedRules,
  MAX_IMPORT_DEPTH,
  RULES_TOKEN_BUDGET,
  type RuleFileEntry,
  RulesLoader,
  type RulesLoaderOptions,
} from './context/rules.js';
export {
  contextUsageRatio,
  effectiveContextWindow,
  estimateMessagesTokens,
  estimateOpenAiTokens,
  estimatePartTokens,
  estimateTextTokens,
  TokenEstimator,
} from './context/tokens.js';
export { BUDGET_WARN_SHARE, BudgetGuard, type BudgetLimits, type BudgetStatus, budgetNote } from './cost/budget.js';
export { type CurrencySetting, formatCost } from './cost/format.js';
export {
  type CostTotals as UsageTotals,
  CostTracker,
  type CostTrackerOptions,
  type Price,
  stepCostUsd,
  type UsageLine,
} from './cost/tracker.js';
export {
  DEFAULT_HOOK_TIMEOUT_MS,
  type HookEntry,
  type HookEventName,
  type HookPayload,
  HookRunner,
  type HookRunnerOptions,
  type HookRunResult,
} from './hooks/runner.js';
export {
  MAX_MCP_DESCRIPTION_CHARS,
  MAX_MCP_RETRIES,
  MAX_MCP_TOOLS_WARNING,
  McpManager,
  type McpManagerOptions,
  type McpServerEntry,
  mcpToolName,
  truncateDescription,
} from './mcp/manager.js';
export {
  HttpMcpTransport,
  MCP_PROTOCOL_FALLBACK,
  MCP_PROTOCOL_LATEST,
  type McpCallResult,
  type McpToolSpec,
  type McpTransport,
  StdioMcpTransport,
} from './mcp/transport.js';
export { type SimpleCommand, type SplitResult, splitCommand } from './permission/bash-split.js';
export { type AskRequest, PermissionBroker } from './permission/broker.js';
export {
  type PermissionCheck,
  type PermissionDecision,
  type PermissionEngine,
  type RuleEngineOptions,
  RulePermissionEngine,
  StubPermissionEngine,
  suggestPattern,
} from './permission/engine.js';
export { flagRules, parseFlagRule } from './permission/flag-rules.js';
export { assertModeAllowed, type ModeSources, PERMISSION_MODE_ENV, resolvePermissionMode } from './permission/mode.js';
export {
  ensureGitignored,
  LOCAL_CONFIG,
  loadProjectPermissionLayers,
  writeProjectRule,
} from './permission/project-rules.js';
export {
  builtinRules,
  LAYER_ORDER,
  type LayerName,
  type LayerRules,
  layerRules,
  type PermissionAction,
  type PermissionConfig,
  PermissionConfigSchema,
  type PermissionMode,
  PermissionModeSchema,
  type RuleLayer,
} from './permission/rules.js';
export { type TrustFile, type TrustPolicy, type TrustState, TrustStore, trustPolicy } from './permission/trust.js';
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
  type ConvertOptions,
  convertToModelMessages,
  IMAGE_OMITTED_NOTE,
  normalizeToolCallId,
} from './provider/convert.js';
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
export { applyQuirks, QUIRKS, type Quirk } from './provider/quirks.js';
export { reasoningOptions, THINKING_BUDGETS } from './provider/reasoning.js';
export {
  type CredentialSource,
  type CustomProviderSpec,
  envCredentials,
  type ModelOverride,
  ProviderRegistry,
  type ProviderRegistryOptions,
} from './provider/registry.js';
export { classifyError, type ErrorClass, type RetryOptions, withRetry } from './provider/retry.js';
export {
  assertHostAllowed,
  buildOpenApiSpec,
  createServerApp,
  extractBearerToken,
  extractHostname,
  fuzzyScore,
  generateServerToken,
  isAllowedHostHeader,
  isLocalHost,
  RateLimiter,
  type RunningServer,
  readServerState,
  removeServerState,
  type ServerAppOptions,
  type ServerState,
  type StartServerOptions,
  scalarDocsHtml,
  searchProjectFiles,
  serverStatePath,
  startServer,
  timingSafeTokenEqual,
  writeServerState,
} from './server/index.js';
export { exportSessionJson, exportSessionMarkdown } from './session/export.js';
export { SessionManager, type SessionManagerOptions } from './session/manager.js';
export { type HeaderRecord, RECORD_VERSION, type SessionRecord, SessionRecordSchema } from './session/records.js';
export { REWIND_LIMITATIONS, rewindSession, type UndoResult, undoLastTurn } from './session/rewind.js';
export { Session, type SessionDeps } from './session/session.js';
export {
  FALLBACK_TITLE_CHARS,
  fallbackTitle,
  type GenerateTitleOptions,
  generateSessionTitle,
  MAX_TITLE_WORDS,
  normalizeTitle,
} from './session/title.js';
export {
  ACTIVE_TURN_STATES,
  canTransition,
  END_TURN_STATES,
  isActiveTurnState,
  TURN_TRANSITIONS,
  type TurnStateListener,
  TurnStateMachine,
} from './session/turn-state.js';
export {
  type LoadSkillsOptions,
  loadSkills,
  type SkillDef,
  SkillRegistry,
} from './skills/index.js';
export { JsonlWriter, readJsonl } from './storage/jsonl.js';
export {
  costBucketFor,
  durationBucketFor,
  isTelemetryEnabled,
  TelemetryClient,
  type TelemetryClientOptions,
  type TelemetryEnvelope,
  type TelemetryEventMap,
  type TelemetryEventName,
} from './telemetry/index.js';
export { askUserTool, NO_USER_ANSWER } from './tool/ask_user/index.js';
export {
  runUserShell,
  USER_SHELL_TIMEOUT_MS,
  type UserShellOptions,
  type UserShellResult,
} from './tool/bash/user-shell.js';
export { defaultTools, ToolRegistry } from './tool/registry.js';
export { DEFAULT_IGNORE, type WalkEntry, type WalkOptions, walk } from './tool/shared/walk.js';
export { createSkillTool } from './tool/skill/index.js';
export { formatTodos, todoReadTool, todoWriteTool } from './tool/todo/index.js';
export { truncateOutput } from './tool/truncate.js';
export {
  defineTool,
  type PermissionSubject,
  type Question,
  type ToolCategory,
  type ToolContext,
  type ToolDef,
  type ToolResult,
} from './tool/types.js';
export {
  atomicReplaceBinary,
  checkForUpdate,
  compareSemver,
  detectInstallMethod,
  type InstallMethod,
  parseSha256Sums,
  type UpdateChannel,
  type UpdateCheckCache,
  type UpdateCheckResult,
  verifyFileSha256,
} from './update/index.js';
export { ERROR_CODES, type ErrorCode, type ErrorCodeInfo, isSamCodeError, SamCodeError } from './util/errors.js';
export { type FrontMatterResult, parseFrontMatter } from './util/frontmatter.js';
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
export { RequestBroker } from './util/request-broker.js';
