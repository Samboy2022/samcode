/** Package name, used in diagnostics and by the scaffold test. */
export const PACKAGE_NAME = '@samcode/sdk';

export {
  createSamCodeClient,
  type RunToCompletionOptions,
  type RunToCompletionResult,
  type SamCodeClient,
  SamCodeClientError,
  type SamCodeClientOptions,
  type TurnCompletion,
  type WaitForIdleOptions,
} from './client.js';
export {
  type CostTotals,
  type ErrorData,
  type EventFilter,
  type Message,
  SAMCODE_EVENT_TYPES,
  type SamCodeEvent,
  type SamCodeEventDataMap,
  type SamCodeEventOf,
  type SamCodeEventType,
  SseParser,
  type TodoItem,
  type Unsubscribe,
  type Usage,
} from './events.js';
export type * from './generated.js';
export { type SpawnedServer, type SpawnServerOptions, spawnLocalServer } from './spawn.js';
