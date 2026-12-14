/** `ThemeProvider` + `useTheme()` ([S04] S7.1): components read colours and glyphs only from here. */
import { createContext, type ReactNode, useContext } from 'react';
import { createTheme, resolveTheme, type Theme, themeNames } from './engine.js';
import { type Glyphs, glyphsFor, spinnerFrames } from './glyphs.js';

export interface ThemeContextValue {
  theme: Theme;
  glyphs: Glyphs;
  spinner: readonly string[];
  /** `--plain` / `ui.plain`: no box drawing, prefixed announcements ([S03] §9). */
  plain: boolean;
  /** Links as OSC 8 hyperlinks (terminal supports them). */
  hyperlinks: boolean;
  /** `ui.codeLineNumbers`: line numbers in code blocks. */
  codeLineNumbers: boolean;
  /** `ui.diffStyle`: auto = split at ≥ 140 columns. */
  diffStyle: 'auto' | 'unified' | 'split';
  /** `ui.notifications` (default bell). */
  notifications: 'off' | 'bell' | 'os';
  /** `ui.showCost` / `ui.showTokens` in the status bar (default on). */
  showCost: boolean;
  showTokens: boolean;
  /** Live theme preview for the theme picker; undefined restores the configured theme. */
  preview?: (name: string | undefined) => void;
  /** Every theme that can be chosen: `system`, built-ins, then custom ones ([S04] S7.2). */
  themeNames: readonly string[];
  /** Problems with custom theme files or the chosen theme (shown in `/settings`). */
  themeError?: string;
}

export interface UiOptions {
  asciiOnly?: boolean;
  reducedMotion?: boolean;
  plain?: boolean;
  hyperlinks?: boolean;
  codeLineNumbers?: boolean;
  diffStyle?: 'auto' | 'unified' | 'split';
  notifications?: 'off' | 'bell' | 'os';
  showCost?: boolean;
  showTokens?: boolean;
  themeNames?: readonly string[];
  themeError?: string;
}

export function themeContextValue(theme: Theme, ui: UiOptions = {}): ThemeContextValue {
  return {
    theme,
    glyphs: glyphsFor(ui),
    spinner: spinnerFrames(ui),
    plain: ui.plain ?? false,
    hyperlinks: ui.hyperlinks ?? false,
    codeLineNumbers: ui.codeLineNumbers ?? false,
    diffStyle: ui.diffStyle ?? 'auto',
    notifications: ui.notifications ?? 'bell',
    showCost: ui.showCost ?? true,
    showTokens: ui.showTokens ?? true,
    themeNames: ui.themeNames ?? themeNames(),
    ...(ui.themeError ? { themeError: ui.themeError } : {}),
  };
}

const ThemeContext = createContext<ThemeContextValue>(
  themeContextValue(createTheme(resolveTheme('samcode-dark'), 'truecolor')),
);

export function ThemeProvider(props: { value: ThemeContextValue; children: ReactNode }) {
  return <ThemeContext.Provider value={props.value}>{props.children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
