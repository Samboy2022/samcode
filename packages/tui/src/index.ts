/** Package name, used in diagnostics and by the scaffold test. Real exports arrive with their Build Plan tasks. */
export const PACKAGE_NAME = '@samcode-code/tui';
export { App, type AppProps } from './app.js';
export type { AuthBridge, AuthProviderRow } from './auth/bridge.js';
export { createEventBatcher, FRAME_MS, subscribeBatched } from './client/in-process.js';
export type { CostReport, HostInfo } from './commands/registry.js';
export type { WelcomeInfo } from './components/Welcome.js';
export type { ModelPrefs, ModelPrefsStore } from './dialogs/ModelPicker.js';
export type { InputHistoryStore, InputServices } from './input/services.js';
export { type LaunchOptions, launchTui, readGitBranch, readGitDirty } from './launch.js';
export { initialState, reducer, type UiState } from './state/reducer.js';
export * from './theme/color.js';
export * from './theme/context.js';
export * from './theme/contrast.js';
export * from './theme/detect.js';
export * from './theme/engine.js';
export * from './theme/glyphs.js';
export { ThemePreview } from './theme/preview.js';
export * from './theme/tokens.js';
