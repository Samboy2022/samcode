/** Props of the interactive `App` ([S04] S6.1). Split from app.tsx to keep files small. */
import type { CoreAPI, ModelRef } from '@samcode-code/core';
import type { AuthBridge } from './auth/bridge.js';
import type { HostInfo } from './commands/registry.js';
import type { PermissionModeName } from './components/StatusBar.js';
import type { WelcomeInfo } from './components/Welcome.js';
import type { ModelPrefsStore } from './dialogs/ModelPicker.js';
import type { InputServices } from './input/services.js';
import type { Notifier } from './notify.js';
import type { SettingsHost } from './screens/Settings.js';
import type { WizardResult, WizardStep } from './screens/Wizard.js';
import type { ScrollSource } from './state/mouse.js';
import type { NoteTone } from './state/reducer.js';
export interface AppProps {
  client: CoreAPI;
  /** Project root (git root or cwd). */
  cwd: string;
  project: string;
  branch?: string;
  model?: ModelRef;
  agent?: string;
  /** `samcode "<prompt>"`: submitted once at start. */
  firstPrompt?: string;
  /** `samcode -c` / `samcode -r <id>`: resume this session on startup. */
  resumeSessionId?: string;
  /** `samcode -r`: open the session picker on startup. */
  openResumePicker?: boolean;
  /** Permission mode of the session, for the status-bar badge (S5.3 AC3). */
  mode?: PermissionModeName;
  /** Uncommitted changes in the project (`●` after the branch). */
  dirty?: boolean;
  /** Turn notifications; defaults to `ui.notifications` (bell / OS notification). */
  notify?: Notifier;
  /** Notes shown at start (untrusted folder, config errors…). */
  startupNotes?: { text: string; tone?: NoteTone; hint?: string }[];
  /** `ui.fullscreen` on a real terminal: alternate screen, pinned input, wheel scrolling. */
  fullscreen?: { scroll?: ScrollSource };
  /** Batch interval for streaming renders (ms); tests use 0. */
  frameMs?: number;
  /** Persist a model chosen with /model (user config). */
  saveModel?: (ref: ModelRef) => Promise<void>;
  /** Summary for the welcome box (version, model and provider names, effort). */
  welcome?: WelcomeInfo;
  /** `/login` and `/logout`; without it they explain how to log in from a terminal. */
  auth?: AuthBridge;
  /** Favourite and recent models for the model picker. */
  modelPrefs?: ModelPrefsStore;
  /** Configured theme name (for the theme picker). */
  theme?: string;
  /** Persist a theme chosen with /theme (user config). */
  saveTheme?: (name: string) => Promise<void>;
  /** History, `@` files, `!` shell and image files for the input box. */
  input?: InputServices;
  /** Version, config files and the cost ledger for `/status` and `/cost`. */
  host?: HostInfo;
  /** Files, managed keys and trust decisions for `/settings`. */
  settings?: SettingsHost;
  /** Start with the setup wizard (first run) or just its folder-trust step (new folder). */
  setup?: { steps: readonly WizardStep[]; onDone?: (r: WizardResult) => void };
}
